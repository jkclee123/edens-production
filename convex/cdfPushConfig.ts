export function getPushConfig() {
  const publicKey = process.env.WEB_PUSH_PUBLIC_KEY;
  const privateKey = process.env.WEB_PUSH_PRIVATE_KEY;
  const subject = process.env.WEB_PUSH_SUBJECT;
  const appOrigin = process.env.CDF_APP_ORIGIN;
  if (!publicKey || !privateKey || !subject || !appOrigin) return null;

  try {
    const url = new URL(appOrigin);
    if (url.protocol !== "https:" || url.href !== url.origin + "/") return null;
    return {
      origin: url.origin,
      vapidDetails: { publicKey, privateKey, subject },
    };
  } catch {
    return null;
  }
}

export function normalizePushEndpoint(endpoint: string) {
  if (endpoint.length > 4096 || /[\s\\#]/.test(endpoint)) return null;

  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.port || url.username || url.password) {
      return null;
    }
    const { hostname } = url;
    if (
      hostname === "fcm.googleapis.com" ||
      hostname === "updates.push.services.mozilla.com" ||
      hostname.endsWith(".push.apple.com") ||
      hostname.endsWith(".notify.windows.com")
    ) {
      return url.href;
    }
  } catch {
    return null;
  }
  return null;
}
