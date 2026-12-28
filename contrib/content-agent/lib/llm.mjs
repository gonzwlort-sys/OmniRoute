import { AppError } from "./errors.mjs";

/** Returns the first complete JSON object found in a model answer, or undefined. */
export function extractJson(content) {
  for (let start = content.indexOf("{"); start !== -1; start = content.indexOf("{", start + 1)) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < content.length; i++) {
      const char = content[i];
      if (inString) {
        if (char === "\\") i++;
        else if (char === '"') inString = false;
      } else if (char === '"') inString = true;
      else if (char === "{") depth++;
      else if (char === "}" && --depth === 0) {
        try {
          return JSON.parse(content.slice(start, i + 1));
        } catch {
          break; // Not JSON from this brace; try the next one.
        }
      }
    }
  }
  return undefined;
}

function httpError(status) {
  if (status === 401 || status === 403)
    return new AppError(502, "OmniRoute ha rechazado la clave. Revisa OMNIROUTE_API_KEY.");
  if (status === 404 || status === 400)
    return new AppError(
      502,
      "OmniRoute no tiene disponible ese modelo. Conecta un proveedor o cambia el modelo en Marca."
    );
  if (status === 429)
    return new AppError(502, "Se ha agotado el cupo de los modelos por ahora. Prueba más tarde.");
  return new AppError(
    502,
    "Ningún modelo de OmniRoute ha podido responder. Prueba en unos minutos."
  );
}

export function createLlm({ baseUrl, apiKey, getModel, fetchImpl = fetch, timeoutMs = 180_000 }) {
  const headers = {
    "Content-Type": "application/json",
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };

  async function request(path, init, limit) {
    let response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(limit),
      });
      if (response.ok) return await response.json();
    } catch (error) {
      if (error?.name === "TimeoutError")
        throw new AppError(504, "El modelo ha tardado demasiado. Vuelve a intentarlo.", {
          cause: error,
        });
      throw new AppError(502, "No hay conexión con OmniRoute. Comprueba que está encendido.", {
        cause: error,
      });
    }
    await response.body?.cancel();
    throw httpError(response.status);
  }

  async function llm({ system, prompt, schema }) {
    const messages = [
      { role: "system", content: system },
      { role: "user", content: prompt },
    ];
    for (let attempt = 0; attempt < 2; attempt++) {
      const body = JSON.stringify({ model: getModel(), messages, stream: false });
      const reply = await request("/v1/chat/completions", { method: "POST", body }, timeoutMs);
      const raw = reply?.choices?.[0]?.message?.content;
      const content = typeof raw === "string" ? raw : "";
      const parsed = schema.safeParse(extractJson(content));
      if (parsed.success) return parsed.data;
      messages.push(
        { role: "assistant", content: content.slice(0, 30000) || "(vacío)" },
        {
          role: "user",
          content: "Eso no cumple el formato. Devuelve solo el objeto JSON pedido, completo.",
        }
      );
    }
    throw new AppError(
      502,
      "El modelo ha respondido en un formato que no sirve. Prueba otra vez o cambia de modelo."
    );
  }

  llm.ping = () => request("/v1/models", { method: "GET" }, 8000);
  return llm;
}
