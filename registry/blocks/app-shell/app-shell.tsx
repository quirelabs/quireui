"use client";

import {
  BellIcon,
  CaretUpDownIcon,
  ChartLineIcon,
  FolderIcon,
  GearSixIcon,
  InfoIcon,
  MagnifyingGlassIcon,
  MonitorIcon,
  MoonIcon,
  PlusIcon,
  SignOutIcon,
  SunIcon,
  TrayIcon,
  UserIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react/ssr";
import { type ReactNode, useState } from "react";
import { cn } from "@/registry/lib/cn";
import { Avatar, AvatarGroup } from "@/registry/ui/avatar";
import { Badge } from "@/registry/ui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSwitcher,
} from "@/registry/ui/breadcrumb";
import { Button } from "@/registry/ui/button";
import { type CommandGroup, CommandPalette } from "@/registry/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/registry/ui/dropdown-menu";
import { Kbd } from "@/registry/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/registry/ui/popover";
import { Progress } from "@/registry/ui/progress";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarItem,
  SidebarPanel,
  SidebarPanelContent,
  SidebarPanelHeader,
  SidebarPanelTrigger,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/registry/ui/sidebar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/registry/ui/table";
import { type Notice, notifications, type Project, projects, tasks, user, workspaces } from "./data";

type Theme = "light" | "dark" | "system";
type Page = "overview" | "inbox" | "projects" | "members" | "settings" | `project:${string}`;

const pages: { value: Page; label: string; icon: ReactNode }[] = [
  { value: "overview", label: "Overview", icon: <ChartLineIcon /> },
  { value: "inbox", label: "Inbox", icon: <TrayIcon /> },
  { value: "projects", label: "Projects", icon: <FolderIcon /> },
];
const workspacePages: { value: Page; label: string; icon: ReactNode }[] = [
  { value: "members", label: "Members", icon: <UsersThreeIcon /> },
  { value: "settings", label: "Settings", icon: <GearSixIcon /> },
];

// Sets the class the tokens read. Swap it for your app's theme handling, like next-themes.
function applyTheme(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

const dot = (color: string) => <span aria-hidden className="size-2 rounded-full" style={{ background: color }} />;

function Workspace() {
  const [current, setCurrent] = useState(workspaces[0].value);
  const label = workspaces.find((workspace) => workspace.value === current)?.label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-sidebar-row
        className="focus-ring motion-control flex h-(--qui-item-h) w-full items-center gap-2 rounded-control px-[calc((var(--qui-item-h)-1.25rem)/2)] text-left text-(length:--qui-text) font-medium hover:bg-surface-hover"
      >
        <Avatar name={label ?? ""} size="xs" shape="square" />
        <span data-sidebar-label className="motion-fade min-w-0 flex-1 truncate">
          {label}
        </span>
        <CaretUpDownIcon data-sidebar-label className="motion-fade size-3.5 shrink-0 text-fg-subtle" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={current} onValueChange={setCurrent}>
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          {workspaces.map((workspace) => (
            <DropdownMenuRadioItem key={workspace.value} value={workspace.value} closeOnClick>
              <Avatar name={workspace.label} size="xs" shape="square" />
              {workspace.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem>
          <PlusIcon /> New workspace
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Account({ theme, onTheme }: { theme: Theme; onTheme: (theme: Theme) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-sidebar-row
        className="focus-ring motion-control flex h-(--qui-item-h) w-full items-center gap-2 rounded-control px-[calc((var(--qui-item-h)-1.25rem)/2)] text-left text-(length:--qui-text) hover:bg-surface-hover"
      >
        <Avatar name={user.name} size="xs" />
        <span data-sidebar-label className="motion-fade min-w-0 flex-1 truncate">
          {user.name}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="min-w-56">
        <DropdownMenuLabel>{user.email}</DropdownMenuLabel>
        <DropdownMenuItem>
          <UserIcon /> Profile
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={theme} onValueChange={(value) => onTheme(value as Theme)}>
          <DropdownMenuLabel>Theme</DropdownMenuLabel>
          <DropdownMenuRadioItem value="light">
            <SunIcon /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <MoonIcon /> Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <MonitorIcon /> System
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem>
          <SignOutIcon /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Notifications({ notices, onRead }: { notices: Notice[]; onRead: () => void }) {
  const unread = notices.filter((notice) => notice.unread).length;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
            className="relative"
          />
        }
      >
        <BellIcon />
        {unread > 0 && <span aria-hidden className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary" />}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-1rem))] p-0">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-sm font-medium">Notifications</span>
          <Button size="sm" variant="ghost" disabled={!unread} onClick={onRead}>
            Mark all read
          </Button>
        </div>
        <ul className="flex flex-col py-1">
          {notices.map((notice) => (
            <li key={notice.id} className="flex items-start gap-2.5 px-3 py-2 text-sm">
              <Avatar name={notice.who} size="sm" />
              <p className="min-w-0 flex-1">
                <span className="font-medium">{notice.who}</span> <span className="text-fg-muted">{notice.what}</span>
              </p>
              <span className="nums shrink-0 text-xs text-fg-subtle">{notice.when}</span>
              <span
                aria-hidden
                className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", notice.unread ? "bg-primary" : "bg-transparent")}
              />
              {notice.unread && <span className="sr-only">Unread</span>}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function ProjectsPage({ onOpen }: { onOpen: (project: Project) => void }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Project</TableHead>
          <TableHead className="hidden @xl/page:table-cell">Lead</TableHead>
          <TableHead>Due</TableHead>
          <TableHead className="w-40">Progress</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {projects.map((project) => (
          <TableRow key={project.value}>
            <TableCell>
              <button
                type="button"
                onClick={() => onOpen(project)}
                className="focus-ring inline-flex items-center gap-2 rounded-sm font-medium hover:underline"
              >
                {dot(project.color)}
                {project.label}
              </button>
            </TableCell>
            <TableCell className="hidden text-fg-muted @xl/page:table-cell">{project.lead}</TableCell>
            <TableCell className="nums text-fg-muted">{project.due}</TableCell>
            <TableCell>
              <Progress value={project.progress} size="sm" aria-label={`${project.label} progress`} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const tones = { Todo: "neutral", "In progress": "info", Done: "success" } as const;

function ProjectPage({ project }: { project: Project }) {
  return (
    <div className="flex flex-col gap-4">
      <Progress value={project.progress} label={`Due ${project.due}`} />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24">Task</TableHead>
            <TableHead>Title</TableHead>
            <TableHead className="hidden @md/page:table-cell">Status</TableHead>
            <TableHead className="hidden @3xl/page:table-cell">Assignee</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(tasks[project.value] ?? []).map((task) => (
            <TableRow key={task.id}>
              <TableCell className="nums text-fg-muted">{task.id}</TableCell>
              <TableCell className="whitespace-normal">{task.title}</TableCell>
              <TableCell className="hidden @md/page:table-cell">
                <Badge size="sm" tone={tones[task.status]}>
                  {task.status}
                </Badge>
              </TableCell>
              <TableCell className="hidden text-fg-muted @3xl/page:table-cell">{task.assignee}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Details({ project }: { project: Project }) {
  const list = tasks[project.value] ?? [];
  const people = [...new Set(list.map((task) => task.assignee))];
  const done = list.filter((task) => task.status === "Done").length;
  return (
    <dl className="grid grid-cols-[5.5rem_1fr] items-center gap-x-3 gap-y-4 text-(length:--qui-text)">
      <dt className="text-fg-muted">Lead</dt>
      <dd className="flex items-center gap-2">
        <Avatar name={project.lead} size="xs" />
        {project.lead}
      </dd>
      <dt className="text-fg-muted">Due</dt>
      <dd className="nums">{project.due}</dd>
      <dt className="text-fg-muted">Progress</dt>
      <dd>
        <Progress value={project.progress} size="sm" aria-label={`${project.label} progress`} />
      </dd>
      <dt className="text-fg-muted">Tasks</dt>
      <dd className="nums">
        {done} of {list.length} done
      </dd>
      <dt className="text-fg-muted">People</dt>
      <dd>
        <AvatarGroup size="xs">
          {people.map((name) => (
            <Avatar key={name} name={name} />
          ))}
        </AvatarGroup>
      </dd>
    </dl>
  );
}

function Placeholder({ title }: { title: string }) {
  return (
    <div className="grid min-h-64 place-items-center rounded-float border border-dashed border-border p-8 text-center text-(length:--qui-text) text-fg-muted">
      Your {title.toLowerCase()} page goes here.
    </div>
  );
}

// Inside the provider, so the palette can toggle the sidebar.
function Palette({
  open,
  onOpenChange,
  go,
  onTheme,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  go: (page: Page) => void;
  onTheme: (theme: Theme) => void;
}) {
  const { toggle, togglePanel } = useSidebar();
  const groups: CommandGroup[] = [
    {
      heading: "Go to",
      items: [...pages, ...workspacePages].map((page) => ({
        value: page.value,
        label: page.label,
        icon: page.icon,
        onSelect: () => go(page.value),
      })),
    },
    {
      heading: "Projects",
      items: projects.map((project) => ({
        value: `project:${project.value}`,
        label: project.label,
        icon: dot(project.color),
        onSelect: () => go(`project:${project.value}`),
      })),
    },
    {
      heading: "Actions",
      items: [
        { value: "new-project", label: "New project", icon: <PlusIcon />, onSelect: () => go("projects") },
        { value: "sidebar", label: "Toggle sidebar", icon: <ChartLineIcon />, shortcut: "mod+b", onSelect: toggle },
        { value: "details", label: "Toggle details", icon: <InfoIcon />, shortcut: "mod+i", onSelect: togglePanel },
        {
          value: "light",
          label: "Light theme",
          icon: <SunIcon />,
          keywords: ["appearance"],
          onSelect: () => onTheme("light"),
        },
        {
          value: "dark",
          label: "Dark theme",
          icon: <MoonIcon />,
          keywords: ["appearance"],
          onSelect: () => onTheme("dark"),
        },
      ],
    },
  ];
  return <CommandPalette open={open} onOpenChange={onOpenChange} groups={groups} placeholder="Search or jump to" />;
}

/**
 * The frame an app lives in: a sidebar that collapses to a rail, a top bar with breadcrumbs and
 * notifications, an account menu with the theme, and a command palette on Cmd+K.
 */
export function AppShellBlock({ className }: { className?: string }) {
  const [page, setPage] = useState<Page>("project:atlas");
  const [palette, setPalette] = useState(false);
  const [notices, setNotices] = useState(notifications);
  const [theme, setTheme] = useState<Theme>("system");
  const unread = notices.filter((notice) => notice.unread).length;
  const project = page.startsWith("project:") ? projects.find((item) => `project:${item.value}` === page) : undefined;
  const title = project?.label ?? [...pages, ...workspacePages].find((item) => item.value === page)?.label ?? "";

  const changeTheme = (next: Theme) => {
    setTheme(next);
    applyTheme(next);
  };
  const link = (value: Page) => ({
    href: "#",
    active: page === value || (value === "projects" && Boolean(project)),
    onClick: (event: { preventDefault: () => void }) => {
      event.preventDefault();
      setPage(value);
    },
  });

  return (
    <SidebarProvider
      data-slot="app-shell-block"
      storageKey="app-shell"
      panelShortcut="mod+i"
      // The page scrolls inside the shell, so the top bar and sidebar stay put. Drop h-dvh and
      // overflow-y-auto below to let the window scroll instead.
      className={cn("h-dvh min-h-0", className)}
    >
      <Sidebar>
        <SidebarHeader>
          <Workspace />
          <button
            type="button"
            data-sidebar-row
            aria-label="Search"
            onClick={() => setPalette(true)}
            className="focus-ring motion-control flex h-(--qui-item-h) w-full items-center gap-2 rounded-control border border-border bg-surface px-[calc((var(--qui-item-h)-1rem)/2-1px)] text-(length:--qui-text) text-fg-muted hover:text-fg [&_svg]:size-4 [&_svg]:shrink-0"
          >
            <MagnifyingGlassIcon />
            <span data-sidebar-label className="motion-fade flex-1 text-left">
              Search
            </span>
            <Kbd data-sidebar-label shortcut="mod+k" className="motion-fade" />
          </button>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            {pages.map((item) => (
              <SidebarItem
                key={item.value}
                icon={item.icon}
                badge={item.value === "inbox" && unread ? unread : undefined}
                {...link(item.value)}
              >
                {item.label}
              </SidebarItem>
            ))}
          </SidebarGroup>
          <SidebarGroup
            label="Projects"
            action={
              <button
                type="button"
                aria-label="New project"
                onClick={() => setPage("projects")}
                className="focus-ring rounded-sm hover:text-fg [&_svg]:size-3.5"
              >
                <PlusIcon />
              </button>
            }
          >
            {projects.map((item) => (
              <SidebarItem key={item.value} icon={dot(item.color)} {...link(`project:${item.value}`)}>
                {item.label}
              </SidebarItem>
            ))}
          </SidebarGroup>
          <SidebarGroup label="Workspace">
            {workspacePages.map((item) => (
              <SidebarItem key={item.value} icon={item.icon} {...link(item.value)}>
                {item.label}
              </SidebarItem>
            ))}
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <Account theme={theme} onTheme={changeTheme} />
        </SidebarFooter>
      </Sidebar>

      <SidebarInset className="overflow-y-auto">
        <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b border-border bg-bg/90 px-3 backdrop-blur">
          <SidebarTrigger />
          <Breadcrumb className="min-w-0 flex-1">
            {project ? (
              <>
                <BreadcrumbItem>
                  <BreadcrumbLink
                    href="#"
                    onClick={(event) => {
                      event.preventDefault();
                      setPage("projects");
                    }}
                  >
                    Projects
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSwitcher
                  label={project.label}
                  icon={dot(project.color)}
                  current={project.value}
                  items={projects.map((item) => ({
                    value: item.value,
                    label: item.label,
                    icon: dot(item.color),
                    onSelect: () => setPage(`project:${item.value}`),
                  }))}
                />
              </>
            ) : (
              <BreadcrumbItem>
                <BreadcrumbPage>{title}</BreadcrumbPage>
              </BreadcrumbItem>
            )}
          </Breadcrumb>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Search"
            className="md:hidden"
            onClick={() => setPalette(true)}
          >
            <MagnifyingGlassIcon />
          </Button>
          {project && <SidebarPanelTrigger aria-label="Project details" />}
          <Notifications
            notices={notices}
            onRead={() => setNotices((before) => before.map((notice) => ({ ...notice, unread: false })))}
          />
        </header>
        {/* Columns drop out by the page's own width, so the tables fit beside an open sidebar too. */}
        <div className="@container/page flex flex-col gap-4 p-4 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-semibold">{title}</h1>
            {(page === "projects" || project) && (
              <Button size="sm" variant="primary">
                <PlusIcon /> {project ? "New task" : "New project"}
              </Button>
            )}
          </div>
          {project ? (
            <ProjectPage project={project} />
          ) : page === "projects" ? (
            <ProjectsPage onOpen={(item) => setPage(`project:${item.value}`)} />
          ) : (
            <Placeholder title={title} />
          )}
        </div>
      </SidebarInset>
      {project && (
        <SidebarPanel label="Project details">
          <SidebarPanelHeader>{project.label}</SidebarPanelHeader>
          <SidebarPanelContent>
            <Details project={project} />
          </SidebarPanelContent>
        </SidebarPanel>
      )}
      <Palette open={palette} onOpenChange={setPalette} go={setPage} onTheme={changeTheme} />
    </SidebarProvider>
  );
}
