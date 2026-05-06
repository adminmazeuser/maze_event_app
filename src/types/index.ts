export interface User {
  id: string;
  email: string;
  name: string;
  roles: any[];   // 👈 changed to any
  companyId: string;
  companyName: string;
}