'use client';

import { createContext, useContext } from 'react';

// { projects, todos, tasks, error } shared by the sidebar and pages.
export const WorkspaceContext = createContext(null);
export const useWorkspace = () => useContext(WorkspaceContext);
