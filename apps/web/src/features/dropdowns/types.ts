export interface DropdownOption {
  id: string;
  code: string;
  label: string;
  isActive: boolean;
  /** The built-in option an added one works like. */
  worksLike: string | null;
  isBuiltIn: boolean;
  /** Rules depend on it: it can be renamed and moved only. */
  isSystem: boolean;
  /** The application sets it itself, so nobody chooses it in a form. */
  isAutomatic: boolean;
}

export interface Dropdown {
  key: string;
  label: string;
  canAdd: boolean;
  needsWorksLike: boolean;
  options: DropdownOption[];
}
