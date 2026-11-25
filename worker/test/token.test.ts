import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SignJWT } from "jose";
import { InvalidTokenError, verifyIdToken } from "../src/token.ts";
import { claims, PROJECT, signingKey } from "./helpers.ts";

const now = () => Math.floor(Date.now() / 1000);
const rejects = (promise: Promise<unknown>) =>
  assert.rejects(promise, InvalidTokenError);

describe("verifyIdToken", async () => {
  const { keys, sign } = await signingKey();
  const verify = (token: string) =>
    verifyIdToken(token, { projectId: PROJECT, keys });

  it("accepts a valid token", async () => {
    assert.deepEqual(await verify(await sign(claims())), {
      subject: "uid-1",
      email: "reader@example.com",
      emailVerified: true,
    });
  });

  it("reports an unverified email instead of rejecting the token", async () => {
    assert.equal(
      (await verify(await sign(claims({ email_verified: false }))))
        .emailVerified,
      false,
    );
  });

  it("rejects an expired token", async () =>
    rejects(verify(await sign(claims({ exp: now() - 3600 })))));
  it("rejects a token for another project", async () =>
    rejects(verify(await sign(claims({ aud: "other-project" })))));
  it("rejects a token from another issuer", async () =>
    rejects(verify(await sign(claims({ iss: "https://evil.example" })))));
  it("rejects a token issued in the future", async () =>
    rejects(verify(await sign(claims({ iat: now() + 3600 })))));
  it("rejects a token with no subject", async () =>
    rejects(verify(await sign(claims({ sub: "" })))));
  it("rejects a token with no email", async () =>
    rejects(verify(await sign(claims({ email: undefined })))));

  it("rejects a token signed by someone else's key", async () => {
    const forger = await signingKey("key-1");
    await rejects(verify(await forger.sign(claims())));
  });

  it("rejects an HMAC token, a classic way to forge JWTs", async () => {
    const token = await new SignJWT(claims())
      .setProtectedHeader({ alg: "HS256", kid: "key-1" })
      .sign(new TextEncoder().encode("secret"));
    await rejects(verify(token));
  });

  it("rejects something that isn't a token", () =>
    rejects(verify("not-a-token")));
});
