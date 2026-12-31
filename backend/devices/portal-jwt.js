// Signs and verifies the portal's JWT access tokens (HS256).
//
// The signing secret comes from the JWT_SECRET environment variable and is
// never committed. Generate one with:
//     node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const issuer = 'innovera-noc';
const audience = 'innovera-portal';
const algorithm = 'HS256';
const accessSeconds = 300;
const minimumSecretLength = 32;

function jwtSecret() {
    const secret = process.env.JWT_SECRET || '';

    if (secret.length < minimumSecretLength) {
        throw new Error(
            `JWT_SECRET must be set to at least ${minimumSecretLength} characters`
        );
    }

    return secret;
}

function newTokenId() {
    return crypto.randomBytes(16).toString('hex');
}

// Returns { token, jti, expiresIn }. The jti identifies this access token so
// the matching session row can be found, rotated and revoked.
function signAccessToken(user, expiresIn = accessSeconds, jti = newTokenId()) {
    const seconds = Math.max(1, Math.min(accessSeconds, Math.floor(expiresIn)));

    const token = jwt.sign({
        tid: Number(user.tenant_id ?? user.tenantId),
        role: user.role,
        name: user.name,
        email: user.email
    }, jwtSecret(), {
        algorithm,
        issuer,
        audience,
        subject: String(user.id),
        jwtid: jti,
        expiresIn: seconds
    });

    return { token, jti, expiresIn: seconds };
}

// Returns the verified claims, or null for any invalid, expired or forged token.
function verifyAccessToken(token) {
    try {
        const claims = jwt.verify(token, jwtSecret(), {
            algorithms: [algorithm],
            issuer,
            audience,
            clockTolerance: 5
        });

        if (typeof claims.sub !== 'string' || typeof claims.jti !== 'string') {
            return null;
        }

        return claims;
    } catch (error) {
        if (error instanceof jwt.JsonWebTokenError) return null;
        throw error;
    }
}

module.exports = {
    accessSeconds,
    jwtSecret,
    newTokenId,
    signAccessToken,
    verifyAccessToken
};
