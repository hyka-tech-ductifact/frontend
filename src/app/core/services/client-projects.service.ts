import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, map, of, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import type {
  CreateProjectDto,
  Project,
  ProjectStatus,
  UpdateProjectDto,
} from '../models/project.model';

/** Shape of a single project as returned by the API (`ProjectResponse`). */
interface ProjectApiResponse {
  id: string;
  name: string;
  address?: string;
  manager_name?: string;
  phone?: string;
  description?: string;
  client_id: string;
  // TODO(api): `status` is pending in the API contract (not in ProjectResponse yet).
  // status?: string;
  // TODO(api): `total_meters` is pending in the API contract (not in ProjectResponse yet).
  // total_meters?: number;
}

/** Shape of the paginated project list returned by `listProjects` (`PaginatedProjectResponse`). */
interface ListProjectApiResponse {
  data: ProjectApiResponse[];
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
}

/** Describes the next lifecycle status a project moves to when advanced. */
const NEXT_STATUS: Record<ProjectStatus, ProjectStatus> = {
  not_started: 'in_progress',
  in_progress: 'completed',
  completed: 'completed',
};

/**
 * Maps a backend project record to the frontend `Project` model.
 * `status` and `totalSquareMeters` are not exposed by the API yet, so the values
 * already held locally for the same project are preserved (never reset to defaults).
 * @param {ProjectApiResponse} response - Raw project record returned by the API.
 * @param {Project | undefined} previous - Project with the same id already held locally, if any.
 * @returns {Project} The mapped frontend project.
 */
function mapProjectResponse(response: ProjectApiResponse, previous?: Project): Project {
  return {
    id: response.id,
    clientId: response.client_id,
    name: response.name,
    description: response.description || undefined,
    address: response.address || undefined,
    managerName: response.manager_name || undefined,
    phone: response.phone || undefined,
    // TODO(api): read `status` from the response once the backend confirms it.
    // status: (response.status as ProjectStatus | undefined) ?? previous?.status ?? 'not_started',
    status: previous?.status ?? 'not_started',
    // TODO(api): read `total_meters` from the response once the backend confirms it.
    // totalSquareMeters: response.total_meters ?? previous?.totalSquareMeters ?? 0,
    totalSquareMeters: previous?.totalSquareMeters ?? 0,
    createdAt: previous?.createdAt,
  };
}

/**
 * API service for the "Client Projects" feature.
 * Lists, creates and deletes the projects of a client.
 */
@Injectable({ providedIn: 'root' })
export class ClientProjectsService {
  private readonly http = inject(HttpClient);

  /** Projects currently loaded for the active client. */
  readonly projects = signal<Project[]>([]);

  /** Whether a projects request is in progress. */
  readonly isLoading = signal(false);

  /** Last error message produced while loading projects, if any. */
  readonly error = signal<string | null>(null);

  /**
   * Loads the projects owned by a client through `GET /clients/{client_id}/projects`
   * (`listProjects`) and syncs the `projects` signal.
   * @param {string} clientId - Unique client identifier.
   * @param {number} page - Page number to request (1-based).
   * @param {number} pageSize - Number of projects per page (max 100).
   * @returns {Observable<Project[]>} Stream emitting the client's projects (empty when the request fails).
   */
  getClientProjects(clientId: string, page = 1, pageSize = 20): Observable<Project[]> {
    this.isLoading.set(true);
    this.error.set(null);

    const params = new HttpParams()
      .set('page', page.toString())
      .set('page_size', pageSize.toString());
    // TODO(api): `status` (string) filter is pending in the API contract; do not send it yet.
    // if (status) params = params.set('status', status);
    // TODO(api): `total_meters` (number) is pending in the API contract; do not send it yet.
    // if (totalMeters !== undefined) params = params.set('total_meters', totalMeters.toString());

    return this.http
      .get<ListProjectApiResponse>(`${environment.apiUrl}/clients/${clientId}/projects`, { params })
      .pipe(
        map((response) => {
          const previousById = new Map(this.projects().map((project) => [project.id, project]));
          return response.data.map((project) =>
            mapProjectResponse(project, previousById.get(project.id)),
          );
        }),
        tap((projects) => {
          this.projects.set(projects);
          this.isLoading.set(false);
        }),
        catchError(() => {
          this.projects.set([]);
          this.error.set('No se pudieron cargar los proyectos.');
          this.isLoading.set(false);
          return of([]);
        }),
      );
  }

  /**
   * Creates a project through `POST /clients/{client_id}/projects` (`createProject`) and
   * appends it to the local project list on success.
   * @param {string} clientId - Unique client identifier.
   * @param {CreateProjectDto} payload - The project payload to submit.
   * @returns {Observable<Project>} Stream emitting the created project.
   */
  createProject(clientId: string, payload: CreateProjectDto): Observable<Project> {
    const body = {
      name: payload.name,
      address: payload.address ?? '',
      manager_name: payload.managerName ?? '',
      phone: payload.phone ?? '',
      description: payload.description ?? '',
    };

    return this.http
      .post<ProjectApiResponse>(`${environment.apiUrl}/clients/${clientId}/projects`, body)
      .pipe(
        map((response) => mapProjectResponse(response)),
        tap((project) => {
          this.projects.update((projects) => [...projects, project]);
        }),
      );
  }

  /**
   * Resolves a project from the currently loaded project list or fetches it from
   * `GET /projects/{project_id}` for direct/edit URL loads.
   * @param {string} projectId - Unique project identifier.
   * @returns {Observable<Project | null>} Stream emitting the project or null on failure.
   */
  getProjectById(projectId: string): Observable<Project | null> {
    const cached = this.projects().find((project) => project.id === projectId);
    if (cached) return of(cached);

    return this.http
      .get<ProjectApiResponse>(`${environment.apiUrl}/projects/${projectId}`)
      .pipe(
        map((response) => mapProjectResponse(response)),
        catchError(() => of(null)),
      );
  }

  /**
   * Updates a project through `PUT /projects/{project_id}` and refreshes the
   * cached project list on success.
   * @param {string} projectId - Unique project identifier.
   * @param {UpdateProjectDto} payload - The project fields to update.
   * @returns {Observable<Project>} Stream emitting the updated project.
   */
  updateProject(projectId: string, payload: UpdateProjectDto): Observable<Project> {
    const body = {
      name: payload.name,
      address: payload.address,
      manager_name: payload.managerName,
      phone: payload.phone,
      description: payload.description,
    };

    return this.http
      .put<ProjectApiResponse>(`${environment.apiUrl}/projects/${projectId}`, body)
      .pipe(
        map((response) => {
          const previous = this.projects().find((project) => project.id === projectId);
          return mapProjectResponse(response, previous);
        }),
        tap((project) => {
          this.projects.update((projects) =>
            projects.map((current) => (current.id === projectId ? project : current)),
          );
        }),
      );
  }

  /**
   * Advances a project to its next lifecycle status. Local state only: the endpoint
   * that updates a project status is not defined in the API yet.
   * @param {string} projectId - Unique project identifier.
   * @returns {void}
   */
  advanceProjectStatus(projectId: string): void {
    // TODO(api): confirm endpoint URL and HTTP method with user for updating a project status.
    // const nextStatus = NEXT_STATUS[currentStatus];
    // return this.http.<METHOD>(`${environment.apiUrl}/<TBD>`, { status: nextStatus }).pipe(
    //   tap(() => this.setLocalStatus(projectId, nextStatus)),
    // );
    this.projects.update((projects) =>
      projects.map((project) =>
        project.id === projectId ? { ...project, status: NEXT_STATUS[project.status] } : project,
      ),
    );
  }

  /**
   * Deletes a project through `DELETE /projects/{project_id}` (`deleteProject`) and removes it
   * from the local list once the request succeeds. The caller must subscribe for the request
   * to fire. Always sends `cascade=true` so projects with orders can be deleted.
   * @param {string} projectId - Unique project identifier.
   * @returns {Observable<void>} Stream that completes when the project is deleted.
   */
  deleteProject(projectId: string): Observable<void> {
    const params = new HttpParams().set('cascade', 'true');

    return this.http.delete<void>(`${environment.apiUrl}/projects/${projectId}`, { params }).pipe(
      tap(() => {
        this.projects.update((projects) => projects.filter((project) => project.id !== projectId));
      }),
    );
  }
}
