type CatalogOutputKind = 'pseudo' | 'typegen';
/**
 * Shared physical-path and inode validation for typegen and pseudo output.
 * Keeping this in one Node-only module prevents the CLI and public writer from
 * drifting on symlink, hard-link, duplicate-output, and input-tree checks.
 */
export declare function validateCatalogOutputs(files: string[], destinations: string[], inputDirectory: string | null, label: CatalogOutputKind): void;
export declare function validateTypegenCatalogOutput(inputFiles: string[], output: string): void;
export declare function writeTypegenCatalogOutput(inputFiles: string[], output: string, content: string): void;
/**
 * Stage every pseudo catalog before committing any of them. Existing outputs
 * are retained as same-filesystem backups until all replacements succeed.
 * If a later rename fails, earlier replacements are reversed in reverse order.
 *
 * This provides rollback for reported filesystem errors; it is not a crash-
 * atomic multi-file transaction. A process or machine crash during commit can
 * still leave a partially installed set and its recovery files.
 */
export declare function writePseudoOutputsTransactionally(files: string[], inputDirectory: string | null, generated: readonly {
    dest: string;
    content: string;
}[]): void;
export {};
