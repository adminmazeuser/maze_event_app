"use client";

import { memo } from "react";
import { User, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

export interface HeaderUserRole {
  id: number;
  name: string;
  clientId?: number;
}

export interface HeaderUser {
  name: string;
  email: string;
  roles: HeaderUserRole[];
}

interface DashboardHeaderProps {
  user: HeaderUser | null;
  onSignOut: () => void;
}

// Role names arrive as "Client Administrator" (login) or "client_administrator"
// (raw token role), so compare case-insensitively with "_" treated as a space.
const ADMIN_ROLES = ["admin", "client administrator"];

function getDisplayRole(roles: HeaderUserRole[]): string {
  const isAdmin = (roles || []).some((r) =>
    ADMIN_ROLES.includes(String(r?.name ?? "").toLowerCase().replace(/_/g, " ").trim()),
  );
  return isAdmin ? "Admin" : "Subscriber";
}

// Memoised: the dashboard layout re-renders on every page change, but the
// header only needs to when the user or sign-out handler changes.
export const DashboardHeader = memo(function DashboardHeader({ user, onSignOut }: DashboardHeaderProps) {
  const router = useRouter();
  const displayRole = user ? getDisplayRole(user.roles) : "Subscriber";
  const avatarLetter = user?.email?.charAt(0).toUpperCase() ?? "?";
  const displayName = user?.name || user?.email?.split("@")[0] || "User";

  const handleProfileClick = () => {
    router.push("/dashboard/profile");
  };

  return (
    <header className="h-14 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 sticky top-0 z-30 flex items-center justify-end px-6">
      {user && (
        <DropdownMenu>
          <div className="flex items-center gap-3 rounded-xl px-3 py-2">
            {/* Name + email block */}
            <div className="text-right hidden sm:block">
              <p className="text-sm font-semibold leading-none text-foreground">
                {displayName}
              </p>

              <p className="text-xs text-muted-foreground mt-0.5">
                {user.email}
              </p>
            </div>

            {/* Role badge */}
            <span className="hidden sm:inline-flex items-center text-sm font-bold text-black border border-gray-300 px-3 py-1 rounded-full bg-white">
              {displayRole}
            </span>

            {/* Avatar Dropdown Trigger */}
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
              >
                <Avatar className="h-10 w-10 ring-border hover:ring-primary/50 transition-all duration-150 cursor-pointer">
                  <AvatarFallback className="bg-primary text-primary-foreground font-semibold text-sm">
                    {avatarLetter}
                  </AvatarFallback>
                </Avatar>
              </button>
            </DropdownMenuTrigger>
          </div>

          <DropdownMenuContent
            align="end"
            sideOffset={8}
            className="w-60 rounded-xl shadow-lg border border-border p-1"
          >
            {/* Account section header */}
            <DropdownMenuLabel className="font-normal px-3 py-2">
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">
                My Account
              </p>
              {/* <div className="flex items-center gap-3">
                <Avatar className="h-10 w-10 ring-2 ring-border">
                  <AvatarFallback className="bg-primary text-primary-foreground font-semibold">
                    {avatarLetter}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {displayName}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    {user.email}
                  </p>
                  <span className="mt-1 inline-flex items-center text-[10px] font-semibold bg-primary/10 text-primary px-2 py-0.5 rounded-full">
                    {displayRole}
                  </span>
                </div>
              </div> */}
            </DropdownMenuLabel>

            <DropdownMenuSeparator className="my-1" />

            <DropdownMenuItem 
              onClick={handleProfileClick}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 cursor-pointer text-sm text-foreground hover:bg-accent transition-colors"
            >
              <User className="h-4 w-4 text-muted-foreground" />
              Profile
            </DropdownMenuItem>

            <DropdownMenuSeparator className="my-1" />

            <DropdownMenuItem
              onClick={onSignOut}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 cursor-pointer text-sm text-destructive focus:text-destructive focus:bg-destructive/10 transition-colors"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </header>
  );
});
