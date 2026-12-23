import { createHmac } from "node:crypto";
import { errors, jwtVerify, SignJWT } from "jose";

export type AcceptClaims = { requestId: string; name: string; email: string; reason: string };
export type JoinClaims = { requestId: string; hostId: string; name: string };
type Claims = { accept: AcceptClaims; join: JoinClaims };

export class LinkError extends Error {
  constructor(readonly code: "link-invalid" | "link-expired") {
    super(code);
  }
}

/** Signs and checks links. Nothing is stored: the link carries everything. */
export function createTokens(secret: string) {
  // Separate keys, so a value made for one job is useless for the other.
  const derive = (purpose: string) => createHmac("sha256", secret).update(purpose).digest();
  const signingKey = derive("browsercall:links");
  const roomKey = derive("browsercall:rooms");

  return {
    sign<P extends keyof Claims>(purpose: P, claims: Claims[P], seconds: number): Promise<string> {
      return new SignJWT(claims)
        .setProtectedHeader({ alg: "HS256" })
        .setAudience(purpose)
        .setIssuedAt()
        .setExpirationTime(`${seconds}s`)
        .sign(signingKey);
    },

    async verify<P extends keyof Claims>(purpose: P, token: unknown): Promise<Claims[P]> {
      if (typeof token !== "string") throw new LinkError("link-invalid");
      try {
        const options = { audience: purpose, algorithms: ["HS256"], requiredClaims: ["exp"] };
        const { payload } = await jwtVerify(token, signingKey, options);
        return payload as unknown as Claims[P];
      } catch (error) {
        throw new LinkError(error instanceof errors.JWTExpired ? "link-expired" : "link-invalid");
      }
    },

    roomPassword: (requestId: string) =>
      createHmac("sha256", roomKey).update(requestId).digest("base64url"),
  };
}
