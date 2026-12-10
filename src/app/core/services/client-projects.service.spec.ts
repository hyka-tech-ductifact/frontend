import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ClientProjectsService } from './client-projects.service';

describe('ClientProjectsService', () => {
  let service: ClientProjectsService;
  let http: HttpTestingController;

  const projectsUrl = `${environment.apiUrl}/clients/client-id/projects`;
  const apiProject = {
    id: 'project-id',
    client_id: 'client-id',
    name: 'Tower',
    address: '',
    manager_name: '',
    phone: '',
    description: '',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ClientProjectsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists projects without the pending status/total_meters params and keeps local UI state', async () => {
    service.projects.set([
      {
        id: 'project-id',
        clientId: 'client-id',
        name: 'Tower',
        status: 'in_progress',
        totalSquareMeters: 42,
      },
    ]);

    const result = firstValueFrom(service.getClientProjects('client-id'));
    const request = http.expectOne((req) => req.url === projectsUrl);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.keys().sort()).toEqual(['page', 'page_size']);
    request.flush({ data: [apiProject], page: 1, page_size: 20, total_items: 1, total_pages: 1 });

    expect(await result).toMatchObject([
      { id: 'project-id', status: 'in_progress', totalSquareMeters: 42 },
    ]);
  });

  it('falls back to an empty list when loading projects fails', async () => {
    const result = firstValueFrom(service.getClientProjects('client-id'));
    http
      .expectOne((req) => req.url === projectsUrl)
      .flush({ error: 'client not found' }, { status: 404, statusText: 'Not Found' });

    expect(await result).toEqual([]);
    expect(service.error()).not.toBeNull();
  });

  it('updates a project and refreshes the cached list', async () => {
    service.projects.set([
      {
        id: 'project-id',
        clientId: 'client-id',
        name: 'Old Name',
        status: 'not_started',
        totalSquareMeters: 0,
      },
    ]);

    const result = firstValueFrom(
      service.updateProject('project-id', {
        name: 'New Name',
        address: 'Main Street',
        managerName: 'Alex',
        phone: '+34 600',
        description: 'Updated scope',
      }),
    );
    const request = http.expectOne(`${environment.apiUrl}/projects/project-id`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      name: 'New Name',
      address: 'Main Street',
      manager_name: 'Alex',
      phone: '+34 600',
      description: 'Updated scope',
    });
    request.flush({
      id: 'project-id',
      client_id: 'client-id',
      name: 'New Name',
      address: 'Main Street',
      manager_name: 'Alex',
      phone: '+34 600',
      description: 'Updated scope',
    });

    expect(await result).toMatchObject({ name: 'New Name', address: 'Main Street' });
    expect(service.projects()[0]).toMatchObject({ name: 'New Name', managerName: 'Alex' });
  });

  it('deletes a project with cascade and removes it from the list', async () => {
    service.projects.set([
      {
        id: 'project-id',
        clientId: 'client-id',
        name: 'Tower',
        status: 'not_started',
        totalSquareMeters: 0,
      },
    ]);

    const result = firstValueFrom(service.deleteProject('project-id'), { defaultValue: undefined });
    const request = http.expectOne(
      (req) => req.url === `${environment.apiUrl}/projects/project-id`,
    );
    expect(request.request.method).toBe('DELETE');
    expect(request.request.params.get('cascade')).toBe('true');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await result;

    expect(service.projects()).toEqual([]);
  });
});
