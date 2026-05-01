export interface User {
  id: string;
  email: string;
  name: string;
  roles: Array<{
    id: number;
    name: string;
    clientId: number;
    role_resources?: Array<any>;
  }>;
  companyId: string;
  companyName: string;
}