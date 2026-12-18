export type LoginUser = {
  role?: string | null;
  studentPortal?: boolean;
  mustChangePassword?: boolean;
};

export const isAdmissionRole = (role?: string | null) =>
  role?.toUpperCase() === "ADMISSION";

export const existingSessionDestination = (role?: string | null) =>
  isAdmissionRole(role) ? "/admission" : "/dashboard";

export const loginDestination = (user: LoginUser | null | undefined, returnTo?: string | null) => {
  if (user?.studentPortal)
    return user.mustChangePassword ? "/student/change-password" : "/student/portal";
  if (isAdmissionRole(user?.role)) return "/admission";
  return returnTo?.startsWith("/") && !returnTo.startsWith("//")
    ? returnTo
    : "/dashboard";
};
