const apiUrl = (
  import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? 'http://localhost:4000' : '')
).replace(/\/$/, '');

export type UserRole = 'CUSTOMER' | 'AGENT' | 'ADMIN';

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
};

export type AuthResponse = {
  accessToken: string;
  user: AuthUser;
};

export type AdminUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  agentAvailability?: { status: 'AVAILABLE' | 'BUSY' | 'OFFLINE'; updatedAt: string } | null;
};

export type Notification = {
  id: string;
  type: string;
  payload: { message?: string; resourceId?: string };
  read: boolean;
  createdAt: string;
};

export type AgentQueueAnalytics = { open: number; inProgress: number };

export type AnalyticsOverview = {
  conversations: number;
  resolvedByAI: number;
  aiResolutionRate: number;
  unreadNotifications: number;
  ticketsByStatus: Array<{ status: string; _count: { _all: number } }>;
  knowledgeByStatus: Array<{ status: string; _count: { _all: number } }>;
};

export type AnalyticsDay = {
  date: string;
  conversationsCreated: number;
  ticketsCreated: number;
  ticketsResolved: number;
  averageResolutionSeconds: number | null;
  aiResolutions: number;
  aiResolutionRate: number;
};

export type AnalyticsWeek = {
  weekStart: string;
  conversationsCreated: number;
  ticketsCreated: number;
  ticketsResolved: number;
  averageResolutionSeconds: number | null;
  aiResolutions: number;
  aiResolutionRate: number;
};

export type AnalyticsTopic = { topic: string; count: number };

export type AnalyticsSatisfaction = {
  averageRating: number | null;
  totalFeedback: number;
  distribution: Array<{ rating: number; count: number }>;
};

export type AnalyticsTimeseries = {
  range: { from: string; to: string; days: number };
  series: AnalyticsDay[];
  weekly: AnalyticsWeek[];
  summary: {
    conversationsCreated: number;
    ticketsCreated: number;
    ticketsResolved: number;
    averageResolutionSeconds: number | null;
    aiResolutions: number;
    aiResolutionRate: number;
  };
  topics: AnalyticsTopic[];
  satisfaction: AnalyticsSatisfaction;
  ticketsByStatus: Array<{ status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED'; _count: { _all: number } }>;
};

export type KnowledgeModerationStatus = 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'ARCHIVED';
export type KnowledgeIngestionStatus = 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';

export type KnowledgeDocument = {
  id: string;
  title: string;
  sourceType: string;
  status: KnowledgeIngestionStatus;
  moderationStatus: KnowledgeModerationStatus;
  moderationReason: string | null;
  moderationVersion: number;
  ingestionAttempt: number;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  moderatedAt: string | null;
  uploadedBy: { id: string; email: string; name: string };
  moderatedBy: { id: string; email: string; name: string } | null;
};

export type KnowledgeDetail = KnowledgeDocument & { content: string };

export type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type AuditLog = {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; email: string; name: string } | null;
};

export type Ticket = {
  id: string;
  conversationId: string;
  customerId: string;
  subject: string;
  description: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
};

export type Conversation = {
  id: string;
  customerId?: string;
  agentId?: string | null;
  status: 'AI_HANDLING' | 'ESCALATED' | 'WITH_AGENT' | 'RESOLVED' | 'CLOSED';
  updatedAt: string;
  feedback?: { rating: number; comment: string | null } | null;
};

export type ConversationMessage = {
  id: string;
  conversationId: string;
  senderType: 'CUSTOMER' | 'AGENT' | 'AI' | 'SYSTEM';
  senderId: string | null;
  content: string;
  createdAt: string;
  confidence?: number | null;
  grounded?: boolean | null;
  shouldEscalate?: boolean | null;
  sources?: Array<{ title: string; similarity?: number }> | null;
};

export type SendMessageResponse = {
  customerMessage: ConversationMessage;
  assistantMessage: ConversationMessage;
  degraded?: boolean;
};

type AuthLifecycleHandlers = {
  onTokenRefreshed: (accessToken: string) => void;
  onSessionExpired: () => void;
};

let authHandlers: AuthLifecycleHandlers | null = null;
let pendingRefresh: Promise<string | null> | null = null;

export function configureAuthHandlers(handlers: AuthLifecycleHandlers | null): void {
  authHandlers = handlers;
}

async function refreshAccessToken(notify = true): Promise<string | null> {
  if (pendingRefresh) return pendingRefresh;
  pendingRefresh = (async () => {
    const refreshResponse = await fetch(`${apiUrl}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!refreshResponse.ok) {
      return null;
    }
    const { accessToken } = (await refreshResponse.json()) as { accessToken?: string };
    if (!accessToken) return null;
    if (notify) {
      authHandlers?.onTokenRefreshed(accessToken);
    }
    return accessToken;
  })()
    .catch(() => null)
    .finally(() => {
      pendingRefresh = null;
    });
  return pendingRefresh;
}

async function fetchWithToken(token: string, path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${apiUrl}/api${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...init?.headers,
    },
  });
}

async function request<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  let response = await fetchWithToken(token, path, init);

  if (response.status === 401) {
    const nextToken = await refreshAccessToken(true);
    if (nextToken) {
      response = await fetchWithToken(nextToken, path, init);
      if (response.status === 401) {
        authHandlers?.onSessionExpired();
      }
    } else {
      authHandlers?.onSessionExpired();
    }
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message || `Request failed with ${response.status}`);
  }
  return response.json() as Promise<T>;
}

async function publicRequest<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${apiUrl}/api${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message || `Request failed with ${response.status}`);
  }
  return response.json() as Promise<T>;
}

function queryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}

// Deduplicate concurrent session-restore calls (for example under React StrictMode
// double-mount) so refresh-token rotation never triggers reuse detection.
let pendingSessionRestore: Promise<AuthResponse | null> | null = null;

export const api = {
  refreshAccessToken: () => refreshAccessToken(true),
  restoreSession: (): Promise<AuthResponse | null> => {
    if (pendingSessionRestore) return pendingSessionRestore;
    pendingSessionRestore = (async () => {
      const accessToken = await refreshAccessToken(false);
      if (!accessToken) {
        return null;
      }

      const meResponse = await fetch(`${apiUrl}/api/users/me`, {
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (!meResponse.ok) {
        return null;
      }
      const { user } = (await meResponse.json()) as { user: AuthResponse['user'] };
      return { accessToken, user };
    })().finally(() => {
      pendingSessionRestore = null;
    });
    return pendingSessionRestore;
  },
  logout: async () => {
    const response = await fetch(`${apiUrl}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!response.ok) {
      throw new Error(`Request failed with ${response.status}`);
    }
  },
  login: (email: string, password: string) =>
    publicRequest<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  notifications: (token: string) => request<{ notifications: Notification[] }>(token, '/notifications'),
  markAllNotificationsRead: (token: string) =>
    request<{ count: number }>(token, '/notifications/read-all', { method: 'PATCH' }),
  analytics: (token: string) => request<{ overview: AnalyticsOverview }>(token, '/analytics/overview'),
  agentQueueAnalytics: (token: string) => request<{ open: number; inProgress: number }>(token, '/analytics/agent-queue'),
  analyticsTimeseries: (token: string, params: { from?: string; to?: string } = {}) =>
    request<AnalyticsTimeseries>(token, `/analytics/timeseries${queryString(params)}`),
  markResolved: (token: string, conversationId: string) =>
    request<{ conversation: Conversation }>(
      token,
      `/conversations/${conversationId}/resolve`,
      { method: 'POST', body: '{}' },
    ),
  submitFeedback: (
    token: string,
    conversationId: string,
    payload: { rating: number; comment?: string },
  ) =>
    request<{ feedback: { id: string; rating: number; comment: string | null } }>(
      token,
      `/conversations/${conversationId}/feedback`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  adminKnowledge: (
    token: string,
    params: {
      status?: string;
      moderationStatus?: string;
      search?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ) =>
    request<{ documents: KnowledgeDocument[]; pagination: Pagination }>(
      token,
      `/admin/knowledge${queryString(params)}`,
    ),
  adminKnowledgeDetail: (token: string, documentId: string) =>
    request<{ document: KnowledgeDetail }>(token, `/admin/knowledge/${documentId}`),
  moderateKnowledge: (
    token: string,
    documentId: string,
    payload: {
      action: 'APPROVE' | 'REJECT' | 'ARCHIVE' | 'RESTORE';
      expectedVersion: number;
      reason?: string;
    },
  ) =>
    request<{ document: KnowledgeDocument }>(token, `/admin/knowledge/${documentId}/moderation`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  retryKnowledgeIngestion: (token: string, documentId: string, expectedVersion: number) =>
    request<{ document: KnowledgeDocument; jobId: string }>(
      token,
      `/admin/knowledge/${documentId}/retry`,
      { method: 'POST', body: JSON.stringify({ expectedVersion }) },
    ),
  auditLogs: (
    token: string,
    params: {
      action?: string;
      actorId?: string;
      entityType?: string;
      entityId?: string;
      from?: string;
      to?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ) =>
    request<{ logs: AuditLog[]; pagination: Pagination }>(
      token,
      `/admin/audit-logs${queryString(params)}`,
    ),
  tickets: (token: string, role: string) =>
    request<{ tickets: Ticket[] }>(token, role === 'CUSTOMER' ? '/tickets' : '/tickets/agent'),
  listConversations: (token: string) => request<{ conversations: Conversation[] }>(token, '/conversations'),
  createConversation: (token: string) => request<{ conversation: Conversation }>(token, '/conversations', { method: 'POST' }),
  requestHandoff: (token: string, conversationId: string) =>
    request<{ conversation: Conversation }>(token, `/conversations/${conversationId}/handoff`, { method: 'POST' }),
  getMessages: (token: string, conversationId: string) =>
    request<{ messages: ConversationMessage[] }>(token, `/conversations/${conversationId}/messages`),
  sendMessage: (token: string, conversationId: string, content: string) =>
    request<SendMessageResponse>(token, `/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
  createTicket: (token: string, payload: { conversationId: string; subject: string; description: string; priority: Ticket['priority'] }) =>
    request<{ ticket: Ticket }>(token, '/tickets', { method: 'POST', body: JSON.stringify(payload) }),
  updateTicketStatus: (token: string, ticketId: string, status: Ticket['status']) =>
    request<{ ticket: Ticket }>(token, `/tickets/${ticketId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  assignTicket: (token: string, ticketId: string, agentId: string) =>
    request<{ assignment: { ticketId: string; agentId: string } }>(token, `/tickets/${ticketId}/assign`, {
      method: 'PATCH',
      body: JSON.stringify({ agentId }),
    }),
  sendAgentMessage: (token: string, conversationId: string, content: string) =>
    request<{ message: ConversationMessage }>(token, `/conversations/${conversationId}/agent-messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
  updateAgentAvailability: (token: string, status: 'AVAILABLE' | 'BUSY' | 'OFFLINE') =>
    request<{ availability: { agentId: string; status: 'AVAILABLE' | 'BUSY' | 'OFFLINE' } }>(
      token,
      '/tickets/availability',
      { method: 'PATCH', body: JSON.stringify({ status }) },
    ),
  markNotificationRead: (token: string, notificationId: string) =>
    request<{ notification: Notification }>(token, `/notifications/${notificationId}/read`, {
      method: 'PATCH',
    }),
  listAdminUsers: (token: string) => request<{ users: AdminUser[] }>(token, '/admin/users'),
  updateAdminUser: (token: string, userId: string, payload: { role?: UserRole; isActive?: boolean }) =>
    request<{ user: AdminUser }>(token, `/admin/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createKnowledgeDocument: (
    token: string,
    payload: { title: string; content: string; sourceType: 'UPLOAD' | 'URL' | 'MANUAL' },
  ) =>
    request<{ document: KnowledgeDocument }>(token, '/knowledge', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};