export const  decodeJWT = (token:string) => {
  const payload = token.split('.')[1];
  // JWTs use base64url (- and _ instead of + and /, no padding)
  const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
  const decoded = JSON.parse(atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')));
  // New Kaman tokens carry the user id in `sub` instead of `id`
  if (decoded && decoded.id === undefined && decoded.sub !== undefined) {
    decoded.id = decoded.sub;
  }
  return decoded;
}
