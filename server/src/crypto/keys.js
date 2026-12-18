// KEK provider. Dev: env var. Production: replace this with AWS KMS / Vault / GCP KMS.
// The KEK must live OUTSIDE the DB and the blob storage.
export function getKek(version) {
  const hex = process.env[`KEK_V${version}`];
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(`KEK_V${version} missing or not 64 hex chars`);
  }
  return Buffer.from(hex, 'hex');
}
