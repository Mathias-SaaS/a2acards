export type DirectoryFlag = "v1" | "reachable" | "streaming" | "push" | "signed";

export interface DirectoryFilters<Category extends string = string> {
  q: string;
  category: "All" | Category;
  binding: string | null;
  v1: boolean;
  reachable: boolean;
  streaming: boolean;
  push: boolean;
  signed: boolean;
  page: number;
}

export declare const FLAG_PARAMS: readonly DirectoryFlag[];
export declare function clampPage(page: number, totalPages: number): number;
export declare function readDirectoryFilters<Category extends string>(
  params: URLSearchParams,
  options: { categories: readonly Category[]; bindings: readonly string[] },
): DirectoryFilters<Category>;
export declare function writeDirectoryFilters(params: URLSearchParams, filters: DirectoryFilters): void;
