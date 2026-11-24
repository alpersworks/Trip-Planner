export async function postJson<T = any>(
  url: string,
  body: unknown,
  fallbackError = "Request failed. Please try again."
): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const rawText = await response.text();
  let data: any = null;

  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    if (data && typeof data.error === "string" && data.error.trim()) {
      throw new Error(data.error);
    }
    if (response.status === 504 || response.status === 408) {
      throw new Error("The server took too long to respond. Please try again.");
    }
    if (response.status === 429) {
      throw new Error("Too many requests. Please wait a moment and try again.");
    }
    throw new Error(`${fallbackError} (HTTP ${response.status})`);
  }

  if (data === null) {
    throw new Error("Unexpected response from server. Please try again.");
  }

  return data as T;
}
