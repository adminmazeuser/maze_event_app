interface UserData {
  id: string;
  email: string;
  name: string;
  roles: Array<{
    id: number;
    name: string;
    clientId: number;
    role_resources?: Array<{
      resource: string;
      permission_level: number;
      all: boolean;
    }>;
  }>;
  companyId: string;
  companyName: string;
}


export function getUserFromCookie(): UserData | null {
  if (typeof document === "undefined") return null;

  const cookies = document.cookie.split("; ");
  const userCookie = cookies.find((c) => c.startsWith("mazeEvents_user="));

  if (!userCookie) return null;

  try {
    const decoded = decodeURIComponent(userCookie.split("=")[1]);
    return JSON.parse(decoded) as UserData;
  } catch {
    return null;
  }
}