import { get, put, BlobPreconditionFailedError } from "@vercel/blob";

const PATHNAME = "suivi-it/state.json";
const COLLECTIONS = ["tasks", "incidents", "projects", "infrastructure", "history"];
const emptyState = () => Object.fromEntries(COLLECTIONS.map((name) => [name, []]));

async function readState() {
  const blob = await get(PATHNAME, { access: "private", useCache: false });
  if (!blob) return { state: emptyState(), etag: null };
  const state = JSON.parse(await new Response(blob.stream).text());
  for (const name of COLLECTIONS) if (!Array.isArray(state[name])) state[name] = [];
  return { state, etag: blob.blob.etag };
}

function response(status, body) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function isConflict(error) {
  return error instanceof BlobPreconditionFailedError || error?.name === "BlobPreconditionFailedError" || error?.status === 412;
}

export default {
  async fetch(request) {
    try {
      if (request.method === "GET") {
        const { state } = await readState();
        const empty = COLLECTIONS.every((name) => state[name].length === 0);
        return response(200, { state, empty });
      }
      if (request.method !== "POST") {
        return response(405, { error: "Méthode non autorisée." });
      }

      const rawBody = await request.text();
      if (rawBody.length > 5_000_000) return response(413, { error: "Requête trop volumineuse." });
      const body = JSON.parse(rawBody);
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const { state, etag } = await readState();
        if (body.bootstrap === true) {
          const isEmpty = COLLECTIONS.every((name) => state[name].length === 0);
          if (isEmpty && body.state && typeof body.state === "object") {
            for (const name of COLLECTIONS) {
              if (Array.isArray(body.state[name])) state[name] = body.state[name].filter((item) => item && item.id).slice(0, 5000);
            }
          }
        } else {
          if (!Array.isArray(body.operations) || body.operations.length > 2000) return response(400, { error: "Liste d’opérations invalide." });
          for (const operation of body.operations) {
            if (!operation || !COLLECTIONS.includes(operation.collection) || !operation.id) continue;
            const list = state[operation.collection];
            const id = String(operation.id).slice(0, 120);
            const index = list.findIndex((item) => String(item.id) === id);
            if (operation.action === "delete") {
              if (index >= 0) list.splice(index, 1);
            } else if (operation.action === "upsert" && operation.data && typeof operation.data === "object") {
              const record = { ...operation.data, id };
              if (index >= 0) list[index] = record;
              else list.unshift(record);
            }
          }
        }

        try {
          await put(PATHNAME, JSON.stringify(state), {
            access: "private",
            addRandomSuffix: false,
            allowOverwrite: true,
            cacheControlMaxAge: 60,
            ...(etag ? { ifMatch: etag } : {})
          });
          if (body.bootstrap !== true) {
            const { state: verifiedState } = await readState();
            const persisted = (body.operations || []).every((operation) => {
              if (!operation || !COLLECTIONS.includes(operation.collection) || !operation.id) return true;
              const id = String(operation.id).slice(0, 120);
              const record = verifiedState[operation.collection].find((item) => String(item.id) === id);
              if (operation.action === "delete") return !record;
              if (operation.action === "upsert" && operation.data && typeof operation.data === "object") {
                return JSON.stringify(record) === JSON.stringify({ ...operation.data, id });
              }
              return true;
            });
            if (!persisted) {
              if (attempt === 7) return response(409, { error: "La modification n’a pas été confirmée. Réessayez." });
              const backoff = Math.min(1000, 50 * (2 ** attempt)) + Math.random() * 100;
              await new Promise((resolve) => setTimeout(resolve, backoff));
              continue;
            }
          }
          console.info("SUIVI IT write verified", { operations: body.operations?.length || 0, attempt: attempt + 1 });
          return response(200, { ok: true });
        } catch (error) {
          if (!isConflict(error)) throw error;
          if (attempt === 7) return response(409, { error: "Conflit de synchronisation. Réessayez." });
          const backoff = Math.min(1000, 50 * (2 ** attempt)) + Math.random() * 100;
          await new Promise((resolve) => setTimeout(resolve, backoff));
        }
      }
      return response(409, { error: "Conflit de synchronisation. Réessayez." });
    } catch (error) {
      console.error("SUIVI IT storage error:", error);
      return response(500, { error: "Erreur serveur lors de l’accès aux données." });
    }
  }
};
