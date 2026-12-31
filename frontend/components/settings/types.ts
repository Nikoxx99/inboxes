export type Tab =
  | "profile"
  | "domains"
  | "team"
  | "aliases"
  | "labels"
  | "rules"
  | "agents"
  | "organization"
  | "billing"
  | "system"
  | "jobs";

export interface OrgUser {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  created_at: string;
}

export interface AliasUser {
  user_id: string;
  can_send_as: boolean;
  is_default: boolean;
  name: string;
  email: string;
}

export interface AliasWithUsers {
  id: string;
  domain_id: string;
  address: string;
  name: string;
  created_at: string;
  users?: AliasUser[];
}

export interface DiscoveredAddress {
  id: string;
  domain_id: string;
  address: string;
  local_part: string;
  type: string;
  email_count: number;
}

export interface DiscoveredDomain {
  id: string;
  domain: string;
  first_seen_at: string;
}

export interface MyAlias {
  id: string;
  address: string;
  name: string;
  domain_id: string;
  can_send_as: boolean;
  is_default: boolean;
}

export interface ConfirmAction {
  title: string;
  description: string;
  confirmLabel: string;
  destructive: boolean;
  onConfirm: () => void;
}

export interface SettingsFeedbackProps {
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
  onConfirm: (action: ConfirmAction) => void;
}
