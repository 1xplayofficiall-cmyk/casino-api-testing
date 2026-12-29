import { createHash, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE = "admin_session";

// Hash of the login token, so the password itself is never in the repo.
// To change the login: sha256(sha256("username:password")) as hex. Use a long random password.
const LOGIN_HASH = "284aecc78ed5b06f7ecaac8e690697f148061b8f8e41a9e620c2bf8b33da40f9";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export const loginToken = (username: string, password: string) => sha256(`${username}:${password}`);

export const isAdmin = (token = "") => timingSafeEqual(Buffer.from(sha256(token)), Buffer.from(LOGIN_HASH));
