import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { OrderService } from './order.service';
import {
  OrderPiecesService,
  calculateCustomPartArea,
  formatPieceDimensions,
  nextDimensionKey,
  parsePieceDimensions,
} from './order-pieces.service';

describe('OrderPiecesService', () => {
  let service: OrderPiecesService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(OrderPiecesService);
  });

  it('recalculates the unit and total area when measurements or quantity change', () => {
    service.selectPart('part-cr-001');
    expect(service.unitArea()).toBe(2.8);

    service.setDimension('L', 1);
    service.adjustQuantity(2);

    expect(service.unitArea()).toBe(1.4);
    expect(service.quantity()).toBe(3);
    expect(service.estimatedTotalArea()).toBe(4.2);
  });

  it('never lets the quantity drop below one', () => {
    service.selectPart('part-cr-001');
    service.adjustQuantity(-5);

    expect(service.quantity()).toBe(1);
  });

  it('filters the catalog by search term and resets pagination', () => {
    service.loadMore();
    service.setSearchTerm('codo');
    TestBed.tick();

    expect(service.filteredParts().map((part) => part.name)).toEqual([
      'Codo 90° Rectangular',
      'Codo 45° Rectangular',
      'Codo 90° Circular',
    ]);
    expect(service.visibleCount()).toBe(5);
  });

  it('drafts and removes pieces, keeping the added total up to date', () => {
    service.selectPart('part-co-001');
    service.adjustQuantity(1);
    const piece = service.addPiece('order-001');

    expect(piece).toMatchObject({
      orderId: 'order-001',
      name: 'Codo 90° Rectangular',
      dimensions: 'a: 0.4m, b: 0.3m, R: 0.5m',
      quantity: 2,
    });
    expect(service.selectedPart()).toBeNull();
    expect(service.addedTotalArea()).toBe(service.calculateTotalArea(piece!.unitArea, 2));

    service.removePiece(piece!.id);
    expect(service.addedPieces()).toEqual([]);
    expect(service.addedTotalArea()).toBe(0);
  });

  it('commits the drafted pieces to the order', async () => {
    const orderService = TestBed.inject(OrderService);
    service.selectPart('part-cc-001');
    service.addPiece('order-001');

    service.commitToOrder();

    const pieces = await firstValueFrom(orderService.getOrderPieces('order-001'));
    expect(pieces.some((piece) => piece.name === 'Conducto Circular')).toBe(true);
    expect(service.addedPieces()).toEqual([]);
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

    it('adds the custom part to the catalog and drafts it for the order', () => {
      const piece = service.addCustomPart('order-001', payload);

      expect(piece).toMatchObject({
        orderId: 'order-001',
        name: 'Pieza Especial',
        description: 'Pieza Especial',
        dimensions: 'a: 0.4m, b: 0.3m, L: 2m',
        unitArea: 2.8,
        quantity: 2,
        material: 'sheet',
      });
      expect(service.addedPieces()).toEqual([piece]);
      expect(service.catalog()[0]).toMatchObject({ name: 'Pieza Especial', isCustom: true });

      service.selectPart(service.catalog()[0].id);
      expect(service.unitArea()).toBe(2.8);
    });

    it('keeps the draft for the same order but discards it for another one', () => {
      service.startDraft('order-001');
      service.addCustomPart('order-001', payload);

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

  describe('OrderService piece edits', () => {
    it('updates and deletes a piece keeping the order totals in sync', async () => {
      const orderService = TestBed.inject(OrderService);
      const before = await firstValueFrom(orderService.getOrderById('order-001'));

      orderService.updatePiece('piece-001', {
        dimensions: 'a: 0.4m, b: 0.3m, L: 1m',
        unitArea: 1.4,
        quantity: 10,
      });
      const updated = await firstValueFrom(orderService.getOrderById('order-001'));
      const pieces = await firstValueFrom(orderService.getOrderPieces('order-001'));
      expect(pieces.find((piece) => piece.id === 'piece-001')).toMatchObject({
        quantity: 10,
        unitArea: 1.4,
      });
      expect(updated!.totalPieces).toBe(before!.totalPieces - 2);
      expect(updated!.totalArea).toBeCloseTo(before!.totalArea + 1.4 * 10 - 2.8 * 12);

      orderService.deletePiece('piece-001');
      const remaining = await firstValueFrom(orderService.getOrderPieces('order-001'));
      expect(remaining.some((piece) => piece.id === 'piece-001')).toBe(false);
      expect(await firstValueFrom(orderService.getOrderById('order-001'))).toBeDefined();
    });
  });
});
