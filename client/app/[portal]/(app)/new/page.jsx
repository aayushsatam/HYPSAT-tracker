'use client';

import { NewProjectSetup } from '@/components/project-setup';
import { ErrorNote } from '@/components/shared';
import { useAuth } from '@/lib/auth';

export default function NewProject() {
  const { user } = useAuth();
  if (user.globalRole !== 'admin' && !user.canCreateProjects && !user.canAssignWork) {
    return (
      <ErrorNote inline error="You are not allowed to create projects. Ask an admin." />
    );
  }
  return <NewProjectSetup />;
}
