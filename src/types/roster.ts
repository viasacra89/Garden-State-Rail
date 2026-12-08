export interface RosterEntry {
  rank: number;
  name: string;
  employeeNumber: string;
  seniorityDate?: string;
}

export interface RosterDocument {
  id: string;
  sourceFile: string;
  title: string;
  uploadedAt: string;
  totalPages: number;
  entries: RosterEntry[];
}
