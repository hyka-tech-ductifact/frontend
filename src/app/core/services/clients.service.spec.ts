import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ClientsService } from './clients.service';

describe('ClientsService', () => {
  let service: ClientsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ClientsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists clients with pagination params and syncs the signals', () => {
    service.getClients(2, 10).subscribe();
    const request = http.expectOne((req) => req.url === `${environment.apiUrl}/clients`);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('page_size')).toBe('10');
    request.flush({
      data: [{ id: 'client-id', name: 'Acme', user_id: 'user-id' }],
      page: 2,
      page_size: 10,
      total_items: 11,
      total_pages: 2,
    });

    expect(service.clients()).toHaveLength(1);
    expect(service.totalClients()).toBe(11);
  });

  it('resolves a client from the cached list without calling the API', async () => {
    service.clients.set([{ id: 'client-id', name: 'Acme', user_id: 'user-id' }]);

    expect(await firstValueFrom(service.getClientById('client-id'))).toMatchObject({
      id: 'client-id',
    });
    http.expectNone(`${environment.apiUrl}/clients/client-id`);
  });

  it('fetches a client on a cache miss, stores it and reuses it afterwards', async () => {
    const result = firstValueFrom(service.getClientById('client-id'));
    const request = http.expectOne(`${environment.apiUrl}/clients/client-id`);
    expect(request.request.method).toBe('GET');
    request.flush({ id: 'client-id', name: 'Acme', user_id: 'user-id' });

    expect(await result).toMatchObject({ id: 'client-id' });
    expect(service.selectedClient()).toMatchObject({ id: 'client-id' });
    expect(service.clients()).toEqual([]);

    await firstValueFrom(service.getClientById('client-id'));
    http.expectNone(`${environment.apiUrl}/clients/client-id`);
  });

  it('emits null when the fallback request fails', async () => {
    const result = firstValueFrom(service.getClientById('missing'));
    http
      .expectOne(`${environment.apiUrl}/clients/missing`)
      .flush({ error: 'client not found' }, { status: 404, statusText: 'Not Found' });

    expect(await result).toBeNull();
    expect(service.selectedClient()).toBeNull();
  });

  it('sends only the CreateClientRequest fields when creating a client', async () => {
    const result = firstValueFrom(
      service.createClient({ name: 'Acme', phone: '+34 600', email: '', description: 'Notes' }),
    );
    const request = http.expectOne(`${environment.apiUrl}/clients`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      name: 'Acme',
      phone: '+34 600',
      email: '',
      description: 'Notes',
    });
    request.flush({ id: 'client-id', name: 'Acme', user_id: 'user-id' });

    expect(await result).toMatchObject({ id: 'client-id' });
  });

  it('updates a client and refreshes the cached list', async () => {
    service.clients.set([{ id: 'client-id', name: 'Old Name', phone: '+34 600' }]);

    const result = firstValueFrom(
      service.updateClient('client-id', {
        name: 'New Name',
        phone: '+34 601',
        email: 'new@example.com',
        description: 'Updated notes',
      }),
    );
    const request = http.expectOne(`${environment.apiUrl}/clients/client-id`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      name: 'New Name',
      phone: '+34 601',
      email: 'new@example.com',
      description: 'Updated notes',
    });
    request.flush({
      id: 'client-id',
      name: 'New Name',
      phone: '+34 601',
      email: 'new@example.com',
      description: 'Updated notes',
    });

    expect(await result).toMatchObject({ name: 'New Name' });
    expect(service.clients()[0]).toMatchObject({ name: 'New Name', phone: '+34 601' });
  });

  it('deletes a client with cascade and removes it from the list', async () => {
    service.clients.set([{ id: 'client-id', name: 'Acme', user_id: 'user-id' }]);

    const result = firstValueFrom(service.deleteClient('client-id'), { defaultValue: undefined });
    const request = http.expectOne((req) => req.url === `${environment.apiUrl}/clients/client-id`);
    expect(request.request.method).toBe('DELETE');
    expect(request.request.params.get('cascade')).toBe('true');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await result;

    expect(service.clients()).toEqual([]);
  });
});
