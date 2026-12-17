/** Error codes follow the filesystem-vault contract (02. filesystem-vault-contract). */
export type VaultErrorCode =
  | "FS_FILE_NOT_FOUND"
  | "FS_FILE_EXISTS"
  | "FS_IS_A_DIRECTORY"
  | "FS_NOT_A_DIRECTORY"
  | "FS_DIRECTORY_NOT_EMPTY"
  | "FS_READONLY"
  | "FS_CONFLICT"
  | "FS_PATH_TRAVERSAL"
  | "FS_INVALID_NAME"
  | "FS_INVALID_MOVE";

export class VaultError extends Error {
  readonly code: VaultErrorCode;
  constructor(code: VaultErrorCode, message: string) {
    super(message);
    this.name = "VaultError";
    this.code = code;
  }
}

export function isVaultError(e: unknown, code?: VaultErrorCode): e is VaultError {
  return e instanceof VaultError && (code === undefined || e.code === code);
}
