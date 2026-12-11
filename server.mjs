import crypto from 'node:crypto';
import express from 'express';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  PERMISSION_MATRIX,
  checkCabDeleteSafety,
  checkClientDeleteSafety,
  checkSiteDeleteSafety,
  checkSubVendorDeleteSafety,
  checkVendorDeleteSafety,
  evaluateRbacAuthorization,
  validateCabPayload,
  validateClientPayload,
  validateRoleAssignmentRequest,
  validateSitePayload,
  validateSubVendorPayload,
  validateVendorPayload,
} from './server/rbacPolicy.mjs';
import {
  calculateRateCardSimulation,
  selectApplicableRateCard,
  validateRateCardPayload,
} from './server/rateCardEngine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');

function cleanEnvValue(value) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  return trimmed || undefined;
}

const PUBLIC_FIREBASE_KEYS = [
  ['VITE_FIREBASE_API_KEY', 'FIREBASE_API_KEY'],
  ['VITE_FIREBASE_AUTH_DOMAIN', 'FIREBASE_AUTH_DOMAIN'],
  ['VITE_FIREBASE_PROJECT_ID', 'FIREBASE_PROJECT_ID'],
  ['VITE_FIREBASE_STORAGE_BUCKET', 'FIREBASE_STORAGE_BUCKET'],
  ['VITE_FIREBASE_MESSAGING_SENDER_ID', 'FIREBASE_MESSAGING_SENDER_ID'],
  ['VITE_FIREBASE_APP_ID', 'FIREBASE_APP_ID'],
  ['VITE_FIREBASE_MEASUREMENT_ID', 'FIREBASE_MEASUREMENT_ID'],
  ['VITE_FIREBASE_DATABASE_ID', 'FIREBASE_DATABASE_ID'],
  ['VITE_FIREBASE_FUNCTIONS_REGION', 'FIREBASE_FUNCTIONS_REGION'],
];

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedCerts = { keys: {}, expiresAt: 0 };

async function getGoogleSecureTokenCerts() {
  if (Date.now() < cachedCerts.expiresAt && Object.keys(cachedCerts.keys).length > 0) {
    return cachedCerts.keys;
  }
  const response = await fetch(GOOGLE_CERTS_URL);
  if (!response.ok) {
    throw new Error('Unable to fetch Firebase public certificates.');
  }
  const keys = await response.json();
  const cacheControl = response.headers.get('cache-control') || '';
  const match = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = match ? Number(match[1]) * 1000 : 300_000;
  cachedCerts = { keys, expiresAt: Date.now() + maxAgeMs };
  return keys;
}

function decodeBase64Url(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64');
}

async function verifyFirebaseIdToken(idToken, projectId) {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed bearer token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8'));
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Authentication token expired.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('Token missing subject UID.');
  }
  if (projectId) {
    if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}`) {
      throw new Error('Token audience or issuer mismatch.');
    }
  }

  const certs = await getGoogleSecureTokenCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Signing certificate not found for token key ID.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValid = verifier.verify(certPem, decodeBase64Url(sigB64));
  if (!isValid) {
    throw new Error('Invalid Firebase token signature.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: payload.email_verified === true,
  };
}

function parseFirestoreStringArray(field) {
  const values = field?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values.map((v) => v?.stringValue).filter((s) => typeof s === 'string');
}

async function fetchUserProfileFromFirestoreRest(uid, idToken, projectId, databaseId = '(default)') {
  if (!projectId) {
    throw new Error('Firebase project ID is not configured on the server.');
  }
  const encodedDb = encodeURIComponent(databaseId);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodedDb}/documents/users/${encodeURIComponent(uid)}`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error('Permission denied reading user profile.');
  }
  const docJson = await response.json();
  const fields = docJson.fields ?? {};
  return {
    uid: fields.uid?.stringValue ?? uid,
    fullName: fields.fullName?.stringValue ?? '',
    email: fields.email?.stringValue ?? '',
    role: fields.role?.stringValue ?? '',
    siteIds: parseFirestoreStringArray(fields.siteIds),
    vendorId: fields.vendorId?.stringValue ?? null,
    subVendorId: fields.subVendorId?.stringValue ?? null,
    active: fields.active?.booleanValue === true,
  };
}

export function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  const projectId =
    options.projectId ??
    cleanEnvValue(process.env.VITE_FIREBASE_PROJECT_ID ?? process.env.FIREBASE_PROJECT_ID);
  const databaseId =
    options.databaseId ??
    cleanEnvValue(process.env.VITE_FIREBASE_DATABASE_ID ?? process.env.FIREBASE_DATABASE_ID) ??
    '(default)';

  const resolvePrincipal =
    options.resolvePrincipal ??
    (async (req) => {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return { errorStatus: 401, errorMessage: 'Missing Bearer authorization token.' };
      }
      const idToken = authHeader.slice('Bearer '.length).trim();
      try {
        const claims = await verifyFirebaseIdToken(idToken, projectId);
        const profile = await fetchUserProfileFromFirestoreRest(
          claims.uid,
          idToken,
          projectId,
          databaseId
        );
        if (!profile) {
          return { errorStatus: 403, errorMessage: 'User profile not provisioned in Firestore.' };
        }
        return {
          principal: {
            ...profile,
            uid: claims.uid,
            emailVerified: claims.emailVerified,
          },
        };
      } catch (err) {
        return {
          errorStatus: 401,
          errorMessage: err instanceof Error ? err.message : 'Unauthorized request.',
        };
      }
    });

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/env-config.js', (_req, res) => {
    const publicEnv = {};
    for (const [viteKey, fallbackKey] of PUBLIC_FIREBASE_KEYS) {
      const val = cleanEnvValue(process.env[viteKey] ?? process.env[fallbackKey]);
      if (val) {
        publicEnv[viteKey] = val;
      }
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.status(200).send(`window.__APP_ENV__ = ${JSON.stringify(publicEnv)};`);
  });

  app.get('/api/rbac/permissions', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { principal } = authResult;
    const verdict = evaluateRbacAuthorization(principal, {
      module: 'dashboard_reports',
      action: 'read',
      siteId: principal.role === 'Super Admin' ? null : principal.siteIds?.[0],
    });
    if (!verdict.allowed) {
      return res.status(verdict.status).json({ error: verdict.reason });
    }
    return res.status(200).json({
      uid: principal.uid,
      role: verdict.role,
      siteIds: principal.siteIds ?? [],
      vendorId: principal.vendorId ?? null,
      subVendorId: principal.subVendorId ?? null,
      permissions: PERMISSION_MATRIX[verdict.role],
    });
  });

  app.post('/api/rbac/authorize', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const verdict = evaluateRbacAuthorization(authResult.principal, req.body ?? {});
    if (!verdict.allowed) {
      return res.status(verdict.status).json({ allowed: false, error: verdict.reason });
    }
    return res.status(200).json({ allowed: true, role: verdict.role });
  });

  app.post('/api/rbac/validate-assignment', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const verdict = validateRoleAssignmentRequest(authResult.principal, req.body ?? {});
    if (!verdict.allowed) {
      return res.status(verdict.status).json({ allowed: false, error: verdict.reason });
    }
    return res.status(200).json({ allowed: true });
  });

  app.post('/api/sites/validate', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { payload, existingSites, isEdit } = req.body ?? {};
    const verdict = validateSitePayload(
      authResult.principal,
      payload,
      Array.isArray(existingSites) ? existingSites : [],
      Boolean(isEdit)
    );
    if (!verdict.valid) {
      return res.status(verdict.status).json({ valid: false, error: verdict.error });
    }
    return res.status(200).json({ valid: true, normalizedSiteCode: verdict.normalizedSiteCode });
  });

  app.post('/api/sites/check-delete', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { siteId, linkedCounts } = req.body ?? {};
    const verdict = checkSiteDeleteSafety(authResult.principal, siteId, linkedCounts ?? {});
    if (!verdict.allowed) {
      return res.status(verdict.status).json({ allowed: false, error: verdict.reason });
    }
    return res.status(200).json({ allowed: true });
  });

  app.post('/api/clients/validate', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { payload, existingClients, isEdit } = req.body ?? {};
    const verdict = validateClientPayload(
      authResult.principal,
      payload,
      Array.isArray(existingClients) ? existingClients : [],
      Boolean(isEdit)
    );
    if (!verdict.valid) {
      return res.status(verdict.status).json({ valid: false, error: verdict.error });
    }
    return res.status(200).json({
      valid: true,
      normalizedClientCode: verdict.normalizedClientCode,
      duplicateWarning: verdict.duplicateWarning ?? null,
    });
  });

  app.post('/api/clients/check-delete', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { clientId, linkedCounts } = req.body ?? {};
    const verdict = checkClientDeleteSafety(authResult.principal, clientId, linkedCounts ?? {});
    if (!verdict.allowed) {
      return res.status(verdict.status).json({ allowed: false, error: verdict.reason });
    }
    return res.status(200).json({ allowed: true });
  });

  app.post('/api/vendors/validate', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { payload, existingVendors, activeSiteIds, isEdit } = req.body ?? {};
    const verdict = validateVendorPayload(
      authResult.principal,
      payload,
      Array.isArray(existingVendors) ? existingVendors : [],
      Array.isArray(activeSiteIds) ? activeSiteIds : [],
      Boolean(isEdit)
    );
    if (!verdict.valid) {
      return res.status(verdict.status).json({ valid: false, error: verdict.error });
    }
    return res.status(200).json({
      valid: true,
      normalizedVendorCode: verdict.normalizedVendorCode,
      normalizedSiteIds: verdict.normalizedSiteIds,
      duplicateWarning: verdict.duplicateWarning ?? null,
    });
  });

  app.post('/api/vendors/check-delete', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { vendorId, linkedCounts } = req.body ?? {};
    const verdict = checkVendorDeleteSafety(authResult.principal, vendorId, linkedCounts ?? {});
    if (!verdict.allowed) {
      return res.status(verdict.status).json({ allowed: false, error: verdict.reason });
    }
    return res.status(200).json({ allowed: true });
  });

  app.post('/api/sub-vendors/validate', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { payload, existingSubVendors, activeSiteIds, isEdit } = req.body ?? {};
    const verdict = validateSubVendorPayload(
      authResult.principal,
      payload,
      Array.isArray(existingSubVendors) ? existingSubVendors : [],
      Array.isArray(activeSiteIds) ? activeSiteIds : [],
      Boolean(isEdit)
    );
    if (!verdict.valid) {
      return res.status(verdict.status).json({ valid: false, error: verdict.error });
    }
    return res.status(200).json({
      valid: true,
      normalizedSubVendorCode: verdict.normalizedSubVendorCode,
      normalizedOwnershipType: verdict.normalizedOwnershipType,
      normalizedSiteIds: verdict.normalizedSiteIds,
      duplicateWarning: verdict.duplicateWarning ?? null,
    });
  });

  app.post('/api/sub-vendors/check-delete', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { subVendorId, linkedCounts } = req.body ?? {};
    const verdict = checkSubVendorDeleteSafety(authResult.principal, subVendorId, linkedCounts ?? {});
    if (!verdict.allowed) {
      return res.status(verdict.status).json({ allowed: false, error: verdict.reason });
    }
    return res.status(200).json({ allowed: true });
  });

  app.post('/api/cabs/validate', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { payload, existingCabs, subVendors, vendors, activeSiteIds, isEdit } = req.body ?? {};
    const verdict = validateCabPayload(
      authResult.principal,
      payload,
      Array.isArray(existingCabs) ? existingCabs : [],
      Array.isArray(subVendors) ? subVendors : [],
      Array.isArray(activeSiteIds) ? activeSiteIds : [],
      Boolean(isEdit),
      Array.isArray(vendors) ? vendors : []
    );
    if (!verdict.valid) {
      return res.status(verdict.status).json({ valid: false, error: verdict.error });
    }
    return res.status(200).json({
      valid: true,
      normalizedCabNumber: verdict.normalizedCabNumber,
      normalizedRegistrationNumber: verdict.normalizedRegistrationNumber,
      normalizedOwnershipType: verdict.normalizedOwnershipType,
      ownerId: verdict.ownerId,
      normalizedSiteIds: verdict.normalizedSiteIds,
      expiryWarnings: verdict.expiryWarnings ?? [],
    });
  });

  app.post('/api/cabs/check-delete', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { cabId, linkedCounts } = req.body ?? {};
    const verdict = checkCabDeleteSafety(authResult.principal, cabId, linkedCounts ?? {});
    if (!verdict.allowed) {
      return res.status(verdict.status).json({ allowed: false, error: verdict.reason });
    }
    return res.status(200).json({ allowed: true });
  });

  app.post('/api/rate-cards/validate', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { payload, existingRateCards, refs, isEdit } = req.body ?? {};
    const verdict = validateRateCardPayload(
      authResult.principal,
      payload,
      Array.isArray(existingRateCards) ? existingRateCards : [],
      refs ?? {},
      Boolean(isEdit),
      evaluateRbacAuthorization
    );
    if (!verdict.valid) {
      return res.status(verdict.status ?? 400).json({
        valid: false,
        error: verdict.error,
        slabGaps: verdict.slabGaps ?? [],
      });
    }
    return res.status(200).json({
      valid: true,
      normalizedCode: verdict.normalizedCode,
      normalizedStatus: verdict.normalizedStatus,
      normalizedSlabs: verdict.normalizedSlabs ?? [],
      slabGaps: verdict.slabGaps ?? [],
    });
  });

  app.post('/api/rate-cards/activate', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { payload, existingRateCards, refs, isEdit } = req.body ?? {};
    const verdict = validateRateCardPayload(
      authResult.principal,
      { ...(payload ?? {}), status: 'ACTIVE' },
      Array.isArray(existingRateCards) ? existingRateCards : [],
      refs ?? {},
      Boolean(isEdit),
      evaluateRbacAuthorization
    );
    if (!verdict.valid) {
      return res.status(verdict.status ?? 400).json({
        valid: false,
        error: verdict.error,
        slabGaps: verdict.slabGaps ?? [],
      });
    }
    return res.status(200).json({
      valid: true,
      normalizedCode: verdict.normalizedCode,
      normalizedStatus: 'ACTIVE',
      normalizedSlabs: verdict.normalizedSlabs ?? [],
      slabGaps: verdict.slabGaps ?? [],
    });
  });

  app.post('/api/rate-cards/simulate', async (req, res) => {
    const authResult = await resolvePrincipal(req);
    if (!authResult.principal) {
      return res
        .status(authResult.errorStatus ?? 401)
        .json({ error: authResult.errorMessage ?? 'Unauthorized' });
    }
    const { rateCards, directRateCard, query, input } = req.body ?? {};
    const siteId = directRateCard?.siteId ?? query?.siteId ?? null;
    const rbacVerdict = evaluateRbacAuthorization(authResult.principal, {
      module: 'rate_cards',
      action: 'read',
      siteId,
    });
    if (!rbacVerdict.allowed) {
      return res.status(rbacVerdict.status ?? 403).json({
        ok: false,
        isSimulation: true,
        error: rbacVerdict.reason,
      });
    }

    let selectedCard = directRateCard ?? null;
    if (!selectedCard) {
      const selection = selectApplicableRateCard(
        Array.isArray(rateCards) ? rateCards : [],
        query ?? {}
      );
      if (!selection.found) {
        return res.status(404).json({
          ok: false,
          isSimulation: true,
          code: selection.code,
          error: selection.error,
        });
      }
      selectedCard = selection.rateCard;
    }

    const sim = calculateRateCardSimulation(selectedCard, input ?? {});
    if (!sim.ok) {
      return res.status(400).json(sim);
    }
    return res.status(200).json(sim);
  });

  app.use(express.static(distDir));

  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });

  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3000;
  const app = createApp();
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on 0.0.0.0:${port}`);
  });
}
