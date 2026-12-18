const displayName = (resource: string) =>
  resource.charAt(0).toUpperCase() + resource.slice(1);

export const messages = {
  FETCHED: (resource: string) =>
    `${displayName(resource)} fetched successfully.`,
  EMPTY: (resource: string) => `No ${resource} found. The data array is empty.`,
  CREATED: (resource: string) =>
    `${displayName(resource)} created successfully.`,
  UPDATED: (resource: string) =>
    `${displayName(resource)} updated successfully.`,
  DELETED: (resource: string) =>
    `${displayName(resource)} deleted successfully.`,
  NOT_FOUND: (resource: string) => `${displayName(resource)} not found.`,
};
