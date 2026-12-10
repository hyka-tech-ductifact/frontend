import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { EMPTY, Observable, catchError, finalize, of, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import type {
  Client,
  CreateClientDto,
  PaginatedClientsResponse,
  UpdateClientDto,
} from '../models/client.model';

@Injectable({ providedIn: 'root' })
export class ClientsService {
  private readonly http = inject(HttpClient);

  readonly clients = signal<Client[]>([]);
  readonly totalClients = signal<number>(0);

  /** Client fetched individually through `GET /clients/{client_id}` when it was not in the cached list. */
  readonly selectedClient = signal<Client | null>(null);
  readonly isLoading = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  /**
   * Loads a page of clients and syncs the service state signals.
   * @param {number} page - Page number to request.
   * @param {number} pageSize - Number of clients per page.
   * @returns {Observable<PaginatedClientsResponse>} Stream of the API response.
   */
  getClients(page = 1, pageSize = 20): Observable<PaginatedClientsResponse> {
    this.isLoading.set(true);
    this.error.set(null);

    const params = new HttpParams()
      .set('page', page.toString())
      .set('page_size', pageSize.toString());

    return this.http
      .get<PaginatedClientsResponse>(`${environment.apiUrl}/clients`, {
        params,
      })
      .pipe(
        tap((response) => {
          this.clients.set(response.data);
          this.totalClients.set(response.total_items);
        }),
        catchError((error: unknown) => {
          this.clients.set([]);
          this.totalClients.set(0);
          this.error.set(this.extractErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => {
          this.isLoading.set(false);
        }),
      );
  }

  /**
   * Creates a client through `POST /clients` (`createClient`).
   * Only the fields defined by `CreateClientRequest` are sent.
   * @param {CreateClientDto} payload - The client payload.
   * @returns {Observable<Client>} Stream of the created client response.
   */
  createClient(payload: CreateClientDto): Observable<Client> {
    const body: CreateClientDto = {
      name: payload.name,
      phone: payload.phone,
      email: payload.email,
      description: payload.description,
    };

    return this.http.post<Client>(`${environment.apiUrl}/clients`, body).pipe(
      tap((client) => {
        this.clients.update((clients) => [...clients, client]);
        this.totalClients.update((total) => total + 1);
      }),
    );
  }

  /**
   * Resolves a client, reusing the cached list (or the last individually fetched client)
   * and only calling `GET /clients/{client_id}` (`getClient`) on a cache miss, such as a
   * direct URL load or browser refresh. A fetched client is stored in `selectedClient`
   * so the paginated `clients` list is left untouched.
   * @param {string} id - The client identifier.
   * @returns {Observable<Client | null>} Stream emitting the client, or `null` when it cannot be loaded.
   */
  getClientById(id: string): Observable<Client | null> {
    const cached =
      this.clients().find((client) => client.id === id) ??
      (this.selectedClient()?.id === id ? this.selectedClient() : null);

    if (cached) {
      return of(cached);
    }

    return this.http.get<Client>(`${environment.apiUrl}/clients/${id}`).pipe(
      tap((client) => this.selectedClient.set(client)),
      catchError(() => of(null)),
    );
  }

  /**
   * Updates a client through `PUT /clients/{client_id}` (`updateClient`) and
   * refreshes the cached client state after success.
   * @param {string} id - The client identifier.
   * @param {UpdateClientDto} payload - The partial client payload.
   * @returns {Observable<Client>} Stream emitting the updated client.
   */
  updateClient(id: string, payload: UpdateClientDto): Observable<Client> {
    const body: UpdateClientDto = {
      name: payload.name,
      phone: payload.phone,
      email: payload.email,
      description: payload.description,
    };

    return this.http.put<Client>(`${environment.apiUrl}/clients/${id}`, body).pipe(
      tap((client) => {
        this.clients.update((clients) =>
          clients.map((current) => (current.id === id ? client : current)),
        );
        this.selectedClient.update((current) =>
          current?.id === id ? client : current,
        );
      }),
    );
  }

  /**
   * Deletes a client through `DELETE /clients/{client_id}` (`deleteClient`) and removes it
   * from the `clients` signal once the request succeeds. The caller must subscribe for the
   * request to fire. Always sends `cascade=true` so clients with projects can be deleted.
   * @param {string} id - The unique identifier of the client to delete.
   * @returns {Observable<void>} An observable that completes upon successful deletion.
   */
  public deleteClient(id: string): Observable<void> {
    const params = new HttpParams().set('cascade', 'true');

    return this.http.delete<void>(`${environment.apiUrl}/clients/${id}`, { params }).pipe(
      tap(() => {
        this.clients.update((clients) => clients.filter((client) => client.id !== id));
        this.selectedClient.update((client) => (client?.id === id ? null : client));
        this.totalClients.update((total) => Math.max(0, total - 1));
      }),
    );
  }

  /**
   * Extracts a user-friendly message from an HTTP or runtime error.
   * @param {unknown} error - The captured error value.
   * @returns {string} A user-friendly message.
   */
  private extractErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message) {
      return error.message;
    }

    if (error && typeof error === 'object') {
      const response = error as {
        error?: { message?: string } | string;
        message?: string;
        statusText?: string;
      };

      if (typeof response.error === 'string' && response.error.trim()) {
        return response.error;
      }

      if (
        response.error &&
        typeof response.error === 'object' &&
        'message' in response.error &&
        typeof response.error.message === 'string' &&
        response.error.message.trim()
      ) {
        return response.error.message;
      }

      if (typeof response.message === 'string' && response.message.trim()) {
        return response.message;
      }

      if (typeof response.statusText === 'string' && response.statusText.trim()) {
        return response.statusText;
      }
    }

    return 'No se pudieron cargar los clientes.';
  }
}
