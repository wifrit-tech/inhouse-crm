-- The last day of the invitation. It stays empty for invitations saved before this column.
ALTER TABLE "CollegeApplication" ADD COLUMN "invitationExpiryDate" DATE;
