// Example content for the shell. Replace it with your own routes, projects and people.

export const workspaces = [
  { value: "northwind", label: "Northwind" },
  { value: "globex", label: "Globex" },
];

export const user = { name: "Lena Brandt", email: "lena@northwind.co" };

export type Project = { value: string; label: string; color: string; lead: string; due: string; progress: number };

export const projects: Project[] = [
  { value: "atlas", label: "Atlas", color: "#3e63dd", lead: "Lena Brandt", due: "Nov 28", progress: 64 },
  { value: "beacon", label: "Beacon", color: "#30a46c", lead: "Tomás Reyes", due: "Dec 12", progress: 31 },
  { value: "comet", label: "Comet", color: "#f76b15", lead: "Mei Tanaka", due: "Jan 9", progress: 12 },
];

export type Task = { id: string; title: string; status: "Todo" | "In progress" | "Done"; assignee: string };

export const tasks: Record<string, Task[]> = {
  atlas: [
    { id: "ATL-41", title: "Move billing emails to the new templates", status: "In progress", assignee: "Lena Brandt" },
    { id: "ATL-38", title: "Rate limit the public API", status: "Todo", assignee: "Tomás Reyes" },
    { id: "ATL-35", title: "Export invoices as CSV", status: "Done", assignee: "Mei Tanaka" },
    { id: "ATL-33", title: "Fix the login redirect loop on Safari", status: "Done", assignee: "Lena Brandt" },
  ],
  beacon: [
    { id: "BCN-12", title: "Draft the onboarding checklist", status: "In progress", assignee: "Tomás Reyes" },
    { id: "BCN-9", title: "Interview five trial accounts", status: "Todo", assignee: "Mei Tanaka" },
  ],
  comet: [{ id: "CMT-3", title: "Write the launch brief", status: "Todo", assignee: "Mei Tanaka" }],
};

export type Notice = { id: string; who: string; what: string; when: string; unread: boolean };

export const notifications: Notice[] = [
  { id: "n1", who: "Tomás Reyes", what: "assigned you ATL-38", when: "12m", unread: true },
  { id: "n2", who: "Mei Tanaka", what: "commented on ATL-41", when: "1h", unread: true },
  { id: "n3", who: "Globex", what: "paid INV-1347", when: "3h", unread: true },
  { id: "n4", who: "Lena Brandt", what: "closed ATL-35", when: "Yesterday", unread: false },
];
