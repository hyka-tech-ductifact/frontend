import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { OrderService } from './order.service';

describe('OrderService', () => {
  let service: OrderService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(OrderService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('maps form data to the create-order API and stores the response', async () => {
    const result = firstValueFrom(
      service.createOrder(
        {
          code: 'Order title',
          description: 'Order description',
          priority: 'alta',
          category: 'conductos',
          deliveryDate: '2026-12-01',
        },
        'project-id',
      ),
    );
    const request = http.expectOne(`${environment.apiUrl}/projects/project-id/orders`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ title: 'Order title', description: 'Order description' });
    request.flush({
      id: 'order-id',
      project_id: 'project-id',
      title: 'Order title',
      description: 'Order description',
      status: 'pending',
    });

    expect(await result).toMatchObject({
      id: 'order-id',
      projectId: 'project-id',
      code: 'Order title',
      description: 'Order description',
    });
    expect(await firstValueFrom(service.getOrdersByProjectId('project-id'))).toHaveLength(1);
  });

  it('propagates API errors without adding an order', async () => {
    const result = firstValueFrom(
      service.createOrder({ code: 'Order title', description: 'Description' }, 'project-id'),
    );
    const rejection = expect(result).rejects.toMatchObject({ status: 400 });
    http.expectOne(`${environment.apiUrl}/projects/project-id/orders`).flush(
      { error: 'invalid order' },
      { status: 400, statusText: 'Bad Request' },
    );

    await rejection;
    expect(await firstValueFrom(service.getOrdersByProjectId('project-id'))).toEqual([]);
  });
});
