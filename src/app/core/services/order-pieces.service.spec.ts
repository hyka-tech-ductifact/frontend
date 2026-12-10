import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { OrderService, type OrderPiece } from './order.service';
import {
  OrderPiecesService,
  calculateCustomPartArea,
  formatPieceDimensions,
  nextDimensionKey,
  parsePieceDimensions,
} from './order-pieces.service';

describe('OrderPiecesService', () => {
  let service: OrderPiecesService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(OrderPiecesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Builds a piece definition for the catalog response.
   * @param {string} id - Definition identifier.
   * @param {string} name - Part name.
   * @param {string[]} schema - Dimension keys.
   * @returns {object} The API definition.
   */
  const definition = (id: string, name: string, schema: string[]): object => ({
    id,
    name,
    image_url: '',
    thumbnail_url: '',
    dimension_schema: schema,
    predefined: true,
  });

  /**
   * Loads the catalog through the piece definitions endpoint.
   * @returns {Promise<void>} Resolves once the request is answered.
   */
  const loadCatalog = async (): Promise<void> => {
    const result = firstValueFrom(service.loadCatalog());
    const request = http.expectOne((req) => req.url === `${environment.apiUrl}/piece-definitions`);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('page_size')).toBe('100');
    request.flush({
      data: [
        definition('def-rect', 'Conducto Rectangular', ['a', 'b', 'L']),
        definition('def-codo-90', 'Codo 90° Rectangular', ['a', 'b', 'R']),
        definition('def-circ', 'Conducto Circular', ['D', 'L']),
        definition('def-te', 'Te Rectangular', ['a', 'b', 'L']),
        definition('def-codo-45', 'Codo 45° Rectangular', ['a', 'b', 'R']),
        definition('def-codo-circ', 'Codo 90° Circular', ['D', 'R']),
      ],
      page: 1,
      page_size: 100,
      total_items: 6,
      total_pages: 1,
    });
    await result;
  };

  it('loads the catalog from the piece definitions endpoint', async () => {
    await loadCatalog();

    expect(service.catalog()).toHaveLength(6);
    expect(service.catalog()[0]).toMatchObject({
      id: 'def-rect',
      name: 'Conducto Rectangular',
      dimensions: [
        { key: 'a', defaultValue: 1 },
        { key: 'b', defaultValue: 1 },
        { key: 'L', defaultValue: 1 },
      ],
    });
  });

  it('recalculates the unit and total area when measurements or quantity change', async () => {
    await loadCatalog();
    service.selectPart('def-rect');
    expect(service.unitArea()).toBe(4);

    service.setDimension('L', 2);
    service.adjustQuantity(2);

    expect(service.unitArea()).toBe(8);
    expect(service.quantity()).toBe(3);
    expect(service.estimatedTotalArea()).toBe(24);
  });

  it('never lets the quantity drop below one', async () => {
    await loadCatalog();
    service.selectPart('def-rect');
    service.adjustQuantity(-5);

    expect(service.quantity()).toBe(1);
  });

  it('resets pagination when the search, filter or sort changes', async () => {
    await loadCatalog();
    service.loadMore();
    service.setSort('name_asc');
    TestBed.tick();

    expect(service.visibleCount()).toBe(5);
  });

  it('sends only the selected search, filter and sort to the API', () => {
    service.loadCatalog().subscribe();
    const unfiltered = http.expectOne(
      (req) => req.url === `${environment.apiUrl}/piece-definitions`,
    );
    expect(unfiltered.request.params.keys().sort()).toEqual(['page', 'page_size']);
    unfiltered.flush({ data: [], page: 1, page_size: 100, total_items: 0, total_pages: 0 });

    service.setSearchTerm('  codo ');
    service.setTypeFilter('custom');
    service.toggleIncludeArchived();
    service.setSort('name_desc');
    service.loadCatalog().subscribe();
    const filtered = http.expectOne((req) => req.url === `${environment.apiUrl}/piece-definitions`);
    expect(filtered.request.params.get('search')).toBe('codo');
    expect(filtered.request.params.get('predefined')).toBe('false');
    expect(filtered.request.params.get('include_archived')).toBe('true');
    expect(filtered.request.params.get('sort_by')).toBe('name');
    expect(filtered.request.params.get('sort_order')).toBe('desc');
    filtered.flush({ data: [], page: 1, page_size: 100, total_items: 0, total_pages: 0 });
  });

  it('drafts and removes pieces, keeping the added total up to date', async () => {
    await loadCatalog();
    service.selectPart('def-codo-90');
    service.adjustQuantity(1);
    const piece = service.addPiece('order-001');

    expect(piece).toMatchObject({
      orderId: 'order-001',
      definitionId: 'def-codo-90',
      name: 'Codo 90° Rectangular',
      dimensions: 'a: 1m, b: 1m, R: 1m',
      quantity: 2,
    });
    expect(service.selectedPart()).toBeNull();
    expect(service.addedTotalArea()).toBe(service.calculateTotalArea(piece!.unitArea, 2));

    service.removePiece(piece!.id);
    expect(service.addedPieces()).toEqual([]);
    expect(service.addedTotalArea()).toBe(0);
  });

  it('does not draft a piece with a non-positive dimension', async () => {
    await loadCatalog();
    service.selectPart('def-circ');
    service.setDimension('D', 0);

    expect(service.addPiece('order-001')).toBeUndefined();
    expect(service.addedPieces()).toEqual([]);
  });

  it('creates every drafted piece in the API and clears the draft', async () => {
    await loadCatalog();
    const orderService = TestBed.inject(OrderService);
    service.selectPart('def-circ');
    service.addPiece('order-001');

    const result = firstValueFrom(service.commitToOrder());
    const request = http.expectOne(`${environment.apiUrl}/orders/order-001/pieces`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      title: 'Conducto Circular',
      definition_id: 'def-circ',
      dimensions: { D: 1, L: 1 },
      quantity: 1,
    });
    request.flush({
      id: 'piece-id',
      order_id: 'order-001',
      title: 'Conducto Circular',
      definition_id: 'def-circ',
      dimensions: { D: 1, L: 1 },
      quantity: 1,
    });

    expect(await result).toHaveLength(1);
    const pieces = await firstValueFrom(orderService.getOrderPieces('order-001'));
    expect(pieces).toMatchObject([{ id: 'piece-id', name: 'Conducto Circular' }]);
    expect(service.addedPieces()).toEqual([]);
  });

  it('keeps the draft when creating a piece fails', async () => {
    await loadCatalog();
    service.selectPart('def-circ');
    service.addPiece('order-001');

    const result = firstValueFrom(service.commitToOrder());
    const rejection = expect(result).rejects.toMatchObject({ status: 400 });
    http
      .expectOne(`${environment.apiUrl}/orders/order-001/pieces`)
      .flush({ error: 'invalid' }, { status: 400, statusText: 'Bad Request' });

    await rejection;
    expect(service.addedPieces()).toHaveLength(1);
  });

  describe('custom parts', () => {
    const payload = {
      name: 'Pieza Especial',
      notes: '',
      material: 'sheet' as const,
      photoUrl: null,
      dimensions: [
        { key: 'a', value: 0.4 },
        { key: 'b', value: 0.3 },
        { key: 'L', value: 2 },
      ],
      quantity: 2,
    };

    /**
     * Creates the custom part and answers the piece definition request.
     * @returns {Promise<OrderPiece>} The drafted piece.
     */
    const addCustomPart = async (): Promise<OrderPiece> => {
      const result = firstValueFrom(service.addCustomPart('order-001', payload));
      const request = http.expectOne(`${environment.apiUrl}/piece-definitions`);
      expect(request.request.method).toBe('POST');
      expect(request.request.body instanceof FormData).toBe(true);
      expect(JSON.parse((request.request.body as FormData).get('data') as string)).toEqual({
        name: 'Pieza Especial',
        dimension_schema: ['a', 'b', 'L'],
      });
      request.flush({
        id: 'definition-id',
        name: 'Pieza Especial',
        image_url: '',
        thumbnail_url: '',
        dimension_schema: ['a', 'b', 'L'],
        predefined: false,
      });
      return result;
    };

    it('estimates the area and offers the next free dimension key', () => {
      expect(calculateCustomPartArea(payload.dimensions)).toBeCloseTo(2.8);
      expect(
        calculateCustomPartArea([
          { key: 'x', value: 2 },
          { key: 'y', value: 3 },
        ]),
      ).toBe(6);
      expect(calculateCustomPartArea([])).toBe(0);
      expect(nextDimensionKey(['a', 'b', 'c'])).toBe('d');
    });

    it('creates the piece definition, adds it to the catalog and drafts it for the order', async () => {
      const piece = await addCustomPart();

      expect(piece).toMatchObject({
        orderId: 'order-001',
        definitionId: 'definition-id',
        name: 'Pieza Especial',
        description: 'Pieza Especial',
        dimensions: 'a: 0.4m, b: 0.3m, L: 2m',
        unitArea: 2.8,
        quantity: 2,
        material: 'sheet',
      });
      expect(service.addedPieces()).toEqual([piece]);
      expect(service.catalog()[0]).toMatchObject({
        id: 'definition-id',
        name: 'Pieza Especial',
        isCustom: true,
      });

      service.selectPart(service.catalog()[0].id);
      expect(service.unitArea()).toBe(2.8);
    });

    it('keeps the draft for the same order but discards it for another one', async () => {
      service.startDraft('order-001');
      await addCustomPart();

      service.startDraft('order-001');
      expect(service.addedPieces()).toHaveLength(1);

      service.startDraft('order-002');
      expect(service.addedPieces()).toEqual([]);
    });
  });

  describe('editing existing pieces', () => {
    it('round-trips the dimensions summary of a piece', () => {
      const rows = parsePieceDimensions('a: 0.4m, b: 0.3m, L: 2m');

      expect(rows).toEqual([
        { key: 'a', value: 0.4 },
        { key: 'b', value: 0.3 },
        { key: 'L', value: 2 },
      ]);
      expect(formatPieceDimensions(rows)).toBe('a: 0.4m, b: 0.3m, L: 2m');
    });

    it('keeps the stored unit area for unchanged dimensions and scales it when they change', () => {
      const piece = {
        id: 'piece-x',
        orderId: 'order-001',
        name: 'Codo 90° Rectangular',
        description: '',
        dimensions: 'a: 0.4m, b: 0.3m, R: 0.5m',
        unitArea: 1.2,
        quantity: 1,
        status: 'pending' as const,
      };

      expect(service.calculatePieceUnitArea(piece, parsePieceDimensions(piece.dimensions))).toBe(
        1.2,
      );
      expect(
        service.calculatePieceUnitArea(piece, [
          { key: 'a', value: 0.4 },
          { key: 'b', value: 0.3 },
          { key: 'R', value: 1 },
        ]),
      ).toBe(2.4);
    });
  });
});
