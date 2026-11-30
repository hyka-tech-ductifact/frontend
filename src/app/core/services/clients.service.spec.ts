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
