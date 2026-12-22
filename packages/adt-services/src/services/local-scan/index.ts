// Public scanner API only. Parser, object-name, and concurrency internals
// (./enho, ./object-names, ./concurrency) stay service-internal; service
// tests import them directly by relative path.
export {
  detectRepositoryFormat,
  scanLocalRepository,
  scanAbapgitFormat,
  scanAffFormat,
  type LocalRepositoryFormat,
  type LocalRepositoryScanResult,
  type ScanLocalRepositoryInput,
  type ScanLocalRepositoryResult,
  type ScannedRepositoryObject,
} from './service';
