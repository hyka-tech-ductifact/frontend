/** Lifecycle status of a client project. */
export type ProjectStatus = 'not_started' | 'in_progress' | 'completed';

/**
 * A construction project owned by a client.
 * `status` and `totalSquareMeters` are frontend-only fields: `ProjectResponse`
 * does not expose them yet, so they are kept as local UI state only.
 */
export interface Project {
  id: string;
  clientId: string;
  name: string;
  description?: string;
  address?: string;
  managerName?: string;
  phone?: string;
  // TODO(api): `status` is pending in the API contract (not in ProjectResponse); local UI state only.
  status: ProjectStatus;
  // TODO(api): `total_meters` is pending in the API contract (not in ProjectResponse); local UI state only.
  totalSquareMeters: number;
  createdAt?: string;
}

/** Payload accepted by `POST /clients/{client_id}/projects` (`CreateProjectRequest`). */
export interface CreateProjectDto {
  name: string;
  address?: string;
  managerName?: string;
  phone?: string;
  description?: string;
}

export type UpdateProjectDto = Partial<CreateProjectDto>;
