export type VisibleAdmissionApplication = {
  id: string;
  student: { id: string; fullName: string; registrationId: string };
  college: { id: string; name: string };
  preference: number;
  status: string;
  examStatus: string;
};

export type AdmissionStudentGroup = {
  student: VisibleAdmissionApplication["student"];
  applications: VisibleAdmissionApplication[];
};

export const groupVisibleApplicationsByStudent = (
  applications: VisibleAdmissionApplication[],
): AdmissionStudentGroup[] => {
  const groups = new Map<string, AdmissionStudentGroup>();
  for (const application of applications) {
    const group = groups.get(application.student.id);
    if (group) group.applications.push(application);
    else groups.set(application.student.id, { student: application.student, applications: [application] });
  }
  return [...groups.values()].map((group) => ({
    ...group,
    applications: [...group.applications].sort((a, b) => a.preference - b.preference),
  }));
};
