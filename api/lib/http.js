// Small helper to surface a short snippet of an error body, so the UI shows
// why a provider rejected the request (never includes our own secrets).

export async function snippet(res, max = 160) {
  try {
    const t = await res.text();
    return t.replace(/\s+/g, ' ').slice(0, max);
  } catch (e) {
    return '';
  }
}

export async function httpError(label, res) {
  const s = await snippet(res);
  return new Error(label + ' HTTP ' + res.status + (s ? ' — ' + s : ''));
}
