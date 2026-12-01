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

  const ordersUrl = `${environment.apiUrl}/projects/project-id/orders`;

  /**
   * Loads one order (and optionally one piece) into the service through the list endpoints.
   * @param {string} status - Status returned by the API for the order.
   * @returns {Promise<void>} Resolves once the list requests are answered.
   */
  const loadOrderWithPiece = async (status = 'pending'): Promise<void> => {
    const orders = firstValueFrom(service.loadOrdersByProjectId('project-id'));
    http
      .expectOne((req) => req.url === ordersUrl)
      .flush({
        data: [{ id: 'order-id', project_id: 'project-id', title: 'Order title', status }],
        page: 1,
        page_size: 20,
        total_items: 1,
        total_pages: 1,
      });
    await orders;

    const pieces = firstValueFrom(service.loadOrderPieces('order-id'));
    http
      .expectOne((req) => req.url === `${environment.apiUrl}/orders/order-id/pieces`)
      .flush({
        data: [
          {
            id: 'piece-id',
            order_id: 'order-id',
            title: 'Codo',
            definition_id: 'definition-id',
            dimensions: { a: 0.4, L: 2 },
            quantity: 12,
          },
        ],
        page: 1,
        page_size: 20,
        total_items: 1,
        total_pages: 1,
      });
    await pieces;
  };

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
    const request = http.expectOne(ordersUrl);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ title: 'Order title' });
    request.flush({
      id: 'order-id',
      project_id: 'project-id',
      title: 'Order title',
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
    http
      .expectOne(ordersUrl)
      .flush({ error: 'invalid order' }, { status: 400, statusText: 'Bad Request' });

    await rejection;
    expect(await firstValueFrom(service.getOrdersByProjectId('project-id'))).toEqual([]);
  });

  it('lists the orders of a project and keeps the local-only fields on reload', async () => {
    await loadOrderWithPiece();
    const listRequest = firstValueFrom(service.loadOrdersByProjectId('project-id'));
    const request = http.expectOne((req) => req.url === ordersUrl);
    expect(request.request.params.get('page')).toBe('1');
    expect(request.request.params.get('page_size')).toBe('20');
    request.flush({
      data: [{ id: 'order-id', project_id: 'project-id', title: 'Order title', status: 'pending' }],
      page: 1,
      page_size: 20,
      total_items: 1,
      total_pages: 1,
    });
    await listRequest;

    expect(await firstValueFrom(service.getOrderById('order-id'))).toMatchObject({
      code: 'Order title',
      totalPieces: 12,
    });
  });

  it('updates the order status through PUT and mirrors it on the pieces', async () => {
    await loadOrderWithPiece();

    const result = firstValueFrom(service.updateOrderStatus('order-id', 'completed'));
    const request = http.expectOne(`${environment.apiUrl}/orders/order-id`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ status: 'completed' });
    request.flush({
      id: 'order-id',
      project_id: 'project-id',
      title: 'Order title',
      status: 'completed',
    });

    expect(await result).toMatchObject({ status: 'completed', totalPieces: 12 });
    const pieces = await firstValueFrom(service.getOrderPieces('order-id'));
    expect(pieces[0].status).toBe('completed');
  });

  it('deletes an order with cascade and removes it with its pieces', async () => {
    await loadOrderWithPiece();

    const result = firstValueFrom(service.deleteOrder('order-id'), { defaultValue: undefined });
    const request = http.expectOne((req) => req.url === `${environment.apiUrl}/orders/order-id`);
    expect(request.request.method).toBe('DELETE');
    expect(request.request.params.get('cascade')).toBe('true');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await result;

    expect(await firstValueFrom(service.getOrderById('order-id'))).toBeUndefined();
    expect(await firstValueFrom(service.getOrderPieces('order-id'))).toEqual([]);
  });

  it('updates a piece through PUT and keeps the order totals in sync', async () => {
    await loadOrderWithPiece();

    const result = firstValueFrom(
      service.updatePiece('piece-id', {
        dimensions: 'a: 0.4m, L: 1m',
        unitArea: 1.4,
        quantity: 10,
      }),
    );
    const request = http.expectOne(`${environment.apiUrl}/orders/order-id/pieces/piece-id`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ dimensions: { a: 0.4, L: 1 }, quantity: 10 });
    request.flush({
      id: 'piece-id',
      order_id: 'order-id',
      title: 'Codo',
      definition_id: 'definition-id',
      dimensions: { a: 0.4, L: 1 },
      quantity: 10,
    });

    expect(await result).toMatchObject({
      quantity: 10,
      unitArea: 1.4,
      dimensions: 'a: 0.4m, L: 1m',
    });
    expect(await firstValueFrom(service.getOrderById('order-id'))).toMatchObject({
      totalPieces: 10,
    });
  });

  it('deletes a piece through DELETE and removes it from the order', async () => {
    await loadOrderWithPiece();

    const result = firstValueFrom(service.deletePiece('piece-id'), { defaultValue: undefined });
    const request = http.expectOne(`${environment.apiUrl}/orders/order-id/pieces/piece-id`);
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await result;

    expect(await firstValueFrom(service.getOrderPieces('order-id'))).toEqual([]);
    expect(await firstValueFrom(service.getOrderById('order-id'))).toMatchObject({
      totalPieces: 0,
    });
  });
});
