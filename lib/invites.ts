import { createHash, timingSafeEqual } from 'node:crypto';
import {
  isStagingDeployment,
  type DeploymentEnvironment,
} from './deployment-policy';

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

function codes(env: DeploymentEnvironment) {
  return (env.KK_INVITE_CODES ?? '')
    .split(/[,\n]/)
    .map(code => code.trim())
    .filter(code => Array.from(code).length >= 12);
}

export function registrationMode(env: DeploymentEnvironment = process.env) {
  if (!isStagingDeployment(env)) return 'open';
  return codes(env).length ? 'invite' : 'closed';
}

export function registrationError(
  input: unknown,
  env: DeploymentEnvironment = process.env
) {
  if (!isStagingDeployment(env)) return null;
  const allowed = codes(env);
  if (!allowed.length) return 'REGISTRATION_CLOSED';
  const submitted = digest(typeof input === 'string' ? input.trim() : '');
  // Compare fixed-length values and check the entire list even on a match.
  let found = false;
  for (const code of allowed) {
    found = timingSafeEqual(submitted, digest(code)) || found;
  }
  return found ? null : 'INVALID_INVITE';
}
