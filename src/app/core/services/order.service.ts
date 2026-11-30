import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, Injector, computed, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { map, tap, throwError, type Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Lifecycle status of an order, as defined by the API (`OrderStatus`). */
export type OrderStatus = 'pending' | 'completed';

/** Priority assigned to an order when it is created. */
export type OrderPriority = 'normal' | 'alta' | 'urgente';

/** Category an order belongs to. */
export type OrderCategory = 'conductos' | 'materiales' | 'herramientas';

/** Material a custom piece is made of. */
export type PartMaterial = 'fiber' | 'sheet';

/** One measurement row of a piece or custom part. */
export interface CustomDimension {
  /** Short key of the dimension (e.g. `a`, `L`). */
  key: string;

  /** Value in meters. */
  value: number;
}

/** A single piece included in an order. */
export interface OrderPiece {
  /** Unique piece identifier. */
  id: string;

  /** Identifier of the order this piece belongs to. */
  orderId: string;

  /** Identifier of the piece definition (shape template) the piece was created from. */
  definitionId?: string;

  /** Display name of the piece (e.g. "Conducto Rectangular"). */
  name: string;

  /** Human-readable dimensions summary (e.g. "a: 0.4m, b: 0.3m, L: 2m"). */
  dimensions: string;

  /** Short description of the piece. */
  description: string;

  /** Material area in square meters required by a single unit. */
  unitArea: number;

  /** Number of units ordered for this piece. */
  quantity: number;

  /** Lifecycle status of the piece, mirrors its owning order. */
  status: OrderStatus;

  /** Material of a custom piece. */
  material?: PartMaterial;

  /** Photo (URL or data URL) of a custom piece. */
  photoUrl?: string;
}

/** An order placed within a client project. */
export interface Order {
  /** Unique order identifier. */
  id: string;

  /** Identifier of the parent project this order belongs to. */
  projectId: string;

  /** Short display name/title of the order (e.g. "Codos y Reducciones Planta 1"). */
  code: string;

  /** Short description of the order contents. */
  description: string;

  /** Estimated total price of the order. */
  totalPrice: number;

  /** Name of the client the order belongs to. */
  clientName: string;

  /** Lifecycle status of the order. */
  status: OrderStatus;

  /** Total number of pieces contained in the order. */
  totalPieces: number;

  /** Total square meters of material required by the order. */
  totalArea: number;

  /** ISO creation date of the order. */
  createdAt: string;

  /** Priority of the order. */
  priority?: OrderPriority;

  /** Category of the order. */
  category?: OrderCategory;

  /** Requested delivery date (ISO `yyyy-MM-dd`), if any. */
  deliveryDate?: string;
}

/** Editable fields of a piece, collected by the "edit piece" form. */
export interface PieceChanges {
  /** Human-readable dimensions summary (e.g. "a: 0.4m, b: 0.3m, L: 2m"). */
  dimensions: string;

  /** Material area in square meters required by a single unit. */
  unitArea: number;

  /** Number of units ordered for the piece. */
  quantity: number;
}

/** Data collected by the "new order" form. */
export interface NewOrderPayload {
  /** Title entered in the order form. */
  code: string;
  /** Description entered in the order form. */
  description: string;
  /** Priority selected in the order form, if supplied. */
  priority?: OrderPriority;
  /** Category selected in the order form, if supplied. */
  category?: OrderCategory;
  /** Requested delivery date, if supplied. */
  deliveryDate?: string;
}

/** Fields of an order that can be changed through `PUT /orders/{order_id}` (`UpdateOrderRequest`). */
export interface UpdateOrderPayload {
  /** New title of the order. */
  title?: string;

  /** New status of the order. */
  status?: OrderStatus;
}

/** Shape of a single order as returned by the API (`OrderResponse`). */
interface OrderApiResponse {
  id: string;
  title: string;
  status: OrderStatus;
  project_id: string;
  // TODO(api): `description` is not part of OrderResponse; confirm with backend before reading it.
  // description?: string;
}

/** Shape of the paginated order list returned by `listOrders` (`PaginatedOrderResponse`). */
interface PaginatedOrderApiResponse {
  data: OrderApiResponse[];
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
}

/** Shape of a single piece as returned by the API (`PieceResponse`). */
interface PieceApiResponse {
  id: string;
  title: string;
  definition_id: string;
  dimensions: Record<string, number>;
  quantity: number;
  order_id: string;
}

/** Shape of the paginated piece list returned by `listPieces` (`PaginatedPieceResponse`). */
interface PaginatedPieceApiResponse {
  data: PieceApiResponse[];
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
}

/**
 * Parses the dimensions summary of a piece (e.g. `a: 0.4m, b: 0.3m`) into rows.
 * @param {string} summary - Dimensions summary stored in the piece.
 * @returns {CustomDimension[]} One row per dimension, with values in meters.
 */
export function parsePieceDimensions(summary: string): CustomDimension[] {
  return summary
    .split(',')
    .map((part) => part.split(':').map((text) => text.trim()))
    .filter(([key]) => key)
    .map(([key, value]) => ({ key, value: parseFloat(value ?? '') || 0 }));
}

/**
 * Builds the dimensions summary of a piece (e.g. `a: 0.4m, b: 0.3m`) from rows.
 * @param {CustomDimension[]} dimensions - Rows with values in meters.
 * @returns {string} Dimensions summary to store in the piece.
 */
export function formatPieceDimensions(dimensions: CustomDimension[]): string {
  return dimensions.map(({ key, value }) => `${key}: ${value}m`).join(', ');
}

/**
 * Converts a dimensions summary into the `dimensions` map expected by the API.
 * @param {string} summary - Dimensions summary (e.g. `a: 0.4m, b: 0.3m`).
 * @returns {Record<string, number>} Dimension values keyed by dimension label.
 */
export function toDimensionValues(summary: string): Record<string, number> {
  return Object.fromEntries(parsePieceDimensions(summary).map(({ key, value }) => [key, value]));
}

/**
 * Maps a backend order record to the frontend `Order` model.
 * Fields not exposed by the API (description, price, totals, ...) keep the values already
 * held locally for the same order, or neutral defaults for a new one.
 * @param {OrderApiResponse} response - Raw order record returned by the API.
 * @param {Order | undefined} previous - Order with the same id already held locally, if any.
 * @returns {Order} The mapped frontend order.
 */
function mapOrderResponse(response: OrderApiResponse, previous?: Order): Order {
  return {
    id: response.id,
    projectId: response.project_id,
    code: response.title,
    // TODO(api): read `description` from the response once the backend confirms it.
    // description: response.description ?? '',
    description: previous?.description ?? '',
    totalPrice: previous?.totalPrice ?? 0,
    clientName: previous?.clientName ?? '',
    status: response.status === 'completed' ? 'completed' : 'pending',
    totalPieces: previous?.totalPieces ?? 0,
    totalArea: previous?.totalArea ?? 0,
    // TODO(api): `created_at` is not part of OrderResponse; read it once the backend confirms it.
    createdAt: previous?.createdAt ?? new Date().toISOString(),
    priority: previous?.priority,
    category: previous?.category,
    deliveryDate: previous?.deliveryDate,
  };
}

/**
 * Maps a backend piece record to the frontend `OrderPiece` model.
 * Fields not exposed by the API (description, unit area, material, photo) keep the values
 * already held locally for the same piece, or neutral defaults for a new one.
 * @param {PieceApiResponse} response - Raw piece record returned by the API.
 * @param {OrderStatus} status - Status of the owning order, which pieces mirror locally.
 * @param {OrderPiece | undefined} previous - Piece with the same id (or its draft) held locally, if any.
 * @returns {OrderPiece} The mapped frontend piece.
 */
function mapPieceResponse(
  response: PieceApiResponse,
  status: OrderStatus,
  previous?: OrderPiece,
): OrderPiece {
  return {
    id: response.id,
    orderId: response.order_id,
    definitionId: response.definition_id,
    name: response.title,
    dimensions: formatPieceDimensions(
      Object.entries(response.dimensions).map(([key, value]) => ({ key, value })),
    ),
    // TODO(api): `description` is not part of PieceResponse; confirm with backend before reading it.
    description: previous?.description ?? '',
    // TODO(api): the unit area is not part of PieceResponse; confirm with backend before reading it.
    unitArea: previous?.unitArea ?? 0,
    quantity: response.quantity,
    status,
    // TODO(api): `material` and `photoUrl` are not part of PieceResponse; confirm with backend.
    material: previous?.material,
    photoUrl: previous?.photoUrl,
  };
}

/**
 * API-backed service for the "Orders" feature.
 * Keeps the orders and pieces loaded from the API in memory and exposes them as live
 * Observables so components stay in sync with every mutation.
 */
@Injectable({ providedIn: 'root' })
export class OrderService {
  private readonly http = inject(HttpClient);

  private readonly injector = inject(Injector);

  /** Orders loaded from the API. */
  private readonly orders = signal<Order[]>([]);

  /** Order pieces loaded from the API. */
  private readonly pieces = signal<OrderPiece[]>([]);

  /**
   * Streams the orders that belong to a project, re-emitting on every change.
   * @param {string} projectId - Unique identifier of the parent project.
   * @returns {Observable<Order[]>} Observable with the project's orders.
   */
  getOrdersByProjectId(projectId: string): Observable<Order[]> {
    return toObservable(
      computed(() => this.orders().filter((order) => order.projectId === projectId)),
      { injector: this.injector },
    );
  }

  /**
   * Streams a single order, re-emitting on every change.
   * @param {string} orderId - Unique identifier of the order to resolve.
   * @returns {Observable<Order | undefined>} Observable with the matching order, if any.
   */
  getOrderById(orderId: string): Observable<Order | undefined> {
    return toObservable(
      computed(() => this.orders().find((order) => order.id === orderId)),
      { injector: this.injector },
    );
  }

  /**
   * Streams the pieces that belong to an order, re-emitting on every change.
   * @param {string} orderId - Unique identifier of the owning order.
   * @returns {Observable<OrderPiece[]>} Observable with the order's pieces.
   */
  getOrderPieces(orderId: string): Observable<OrderPiece[]> {
    return toObservable(
      computed(() => this.pieces().filter((piece) => piece.orderId === orderId)),
      { injector: this.injector },
    );
  }

  /**
   * Loads the orders of a project through `GET /projects/{project_id}/orders` (`listOrders`)
   * and replaces the project's orders held in memory.
   * @param {string} projectId - Unique identifier of the parent project.
   * @param {number} page - Page number to request (1-based).
   * @param {number} pageSize - Number of orders per page (max 100).
   * @returns {Observable<Order[]>} Stream emitting the loaded orders.
   */
  loadOrdersByProjectId(projectId: string, page = 1, pageSize = 20): Observable<Order[]> {
    const params = new HttpParams()
      .set('page', page.toString())
      .set('page_size', pageSize.toString());

    return this.http
      .get<PaginatedOrderApiResponse>(`${environment.apiUrl}/projects/${projectId}/orders`, {
        params,
      })
      .pipe(
        map((response) => {
          const previousById = new Map(this.orders().map((order) => [order.id, order]));
          return response.data.map((order) => mapOrderResponse(order, previousById.get(order.id)));
        }),
        tap((loaded) => {
          this.orders.update((current) => [
            ...current.filter((order) => order.projectId !== projectId),
            ...loaded,
          ]);
        }),
      );
  }

  /**
   * Creates an order through `POST /projects/{project_id}/orders` (`createOrder`) and
   * appends it to the in-memory collection only when the request succeeds.
   * @param {NewOrderPayload} payload - Data collected by the new order form.
   * @param {string} projectId - Unique identifier of the owning project.
   * @returns {Observable<Order>} Stream emitting the created order.
   */
  createOrder(payload: NewOrderPayload, projectId: string): Observable<Order> {
    const body = {
      title: payload.code,
      // TODO(api): `description`, `priority`, `category` and `deliveryDate` are not in CreateOrderRequest; do not send until confirmed.
      // description: payload.description,
      // priority: payload.priority,
      // category: payload.category,
      // delivery_date: payload.deliveryDate,
    };

    return this.http
      .post<OrderApiResponse>(`${environment.apiUrl}/projects/${projectId}/orders`, body)
      .pipe(
        map((response) => ({
          ...mapOrderResponse(response),
          // Local-only values collected by the form until the API supports them.
          description: payload.description,
          priority: payload.priority,
          category: payload.category,
          deliveryDate: payload.deliveryDate,
        })),
        tap((order) => {
          this.orders.update((orders) => [...orders, order]);
        }),
      );
  }

  /**
   * Updates an order through `PUT /orders/{order_id}` (`updateOrder`) and syncs the
   * in-memory order (and, when the status changes, the status mirrored by its pieces).
   * @param {string} orderId - Unique identifier of the order to update.
   * @param {UpdateOrderPayload} changes - Fields to update.
   * @returns {Observable<Order>} Stream emitting the updated order.
   */
  updateOrder(orderId: string, changes: UpdateOrderPayload): Observable<Order> {
    return this.http
      .put<OrderApiResponse>(`${environment.apiUrl}/orders/${orderId}`, changes)
      .pipe(
        map((response) =>
          mapOrderResponse(
            response,
            this.orders().find((order) => order.id === orderId),
          ),
        ),
        tap((updated) => {
          this.orders.update((current) =>
            current.map((order) => (order.id === orderId ? updated : order)),
          );
          this.pieces.update((current) =>
            current.map((piece) =>
              piece.orderId === orderId ? { ...piece, status: updated.status } : piece,
            ),
          );
        }),
      );
  }

  /**
   * Updates the status of an existing order through `PUT /orders/{order_id}`.
   * @param {string} orderId - Unique identifier of the order to update.
   * @param {OrderStatus} status - New status value to apply.
   * @returns {Observable<Order>} Stream emitting the updated order.
   */
  updateOrderStatus(orderId: string, status: OrderStatus): Observable<Order> {
    return this.updateOrder(orderId, { status });
  }

  /**
   * Deletes an order through `DELETE /orders/{order_id}` (`deleteOrder`) and removes it and
   * its pieces from memory once the request succeeds. The caller must subscribe for the
   * request to fire. Always sends `cascade=true` so orders with pieces can be deleted.
   * @param {string} orderId - Unique identifier of the order to delete.
   * @returns {Observable<void>} Stream that completes when the order is deleted.
   */
  deleteOrder(orderId: string): Observable<void> {
    const params = new HttpParams().set('cascade', 'true');

    return this.http.delete<void>(`${environment.apiUrl}/orders/${orderId}`, { params }).pipe(
      tap(() => {
        this.orders.update((current) => current.filter((order) => order.id !== orderId));
        this.pieces.update((current) => current.filter((piece) => piece.orderId !== orderId));
      }),
    );
  }

  /**
   * Loads the pieces of an order through `GET /orders/{order_id}/pieces` (`listPieces`),
   * replaces the order's pieces held in memory and refreshes its piece count.
   * @param {string} orderId - Unique identifier of the owning order.
   * @param {number} page - Page number to request (1-based).
   * @param {number} pageSize - Number of pieces per page (max 100).
   * @returns {Observable<OrderPiece[]>} Stream emitting the loaded pieces.
   */
  loadOrderPieces(orderId: string, page = 1, pageSize = 20): Observable<OrderPiece[]> {
    const params = new HttpParams()
      .set('page', page.toString())
      .set('page_size', pageSize.toString());

    return this.http
      .get<PaginatedPieceApiResponse>(`${environment.apiUrl}/orders/${orderId}/pieces`, { params })
      .pipe(
        map((response) => {
          const previousById = new Map(this.pieces().map((piece) => [piece.id, piece]));
          const status = this.statusOfOrder(orderId);
          return response.data.map((piece) =>
            mapPieceResponse(piece, status, previousById.get(piece.id)),
          );
        }),
        tap((loaded) => {
          this.pieces.update((current) => [
            ...current.filter((piece) => piece.orderId !== orderId),
            ...loaded,
          ]);
          // TODO(api): the area totals are not exposed by the API; only the piece count is synced.
          this.orders.update((current) =>
            current.map((order) =>
              order.id === orderId
                ? { ...order, totalPieces: loaded.reduce((sum, p) => sum + p.quantity, 0) }
                : order,
            ),
          );
        }),
      );
  }

  /**
   * Adds a piece to an order through `POST /orders/{order_id}/pieces` (`createPiece`) and
   * appends it to memory once the request succeeds.
   * @param {string} orderId - Unique identifier of the order receiving the piece.
   * @param {OrderPiece} draft - Drafted piece; `definitionId` must reference a piece definition.
   * @returns {Observable<OrderPiece>} Stream emitting the created piece.
   */
  createPiece(orderId: string, draft: OrderPiece): Observable<OrderPiece> {
    if (!draft.definitionId) {
      return throwError(() => new Error('A piece definition id is required to create a piece.'));
    }

    const body = {
      title: draft.name,
      definition_id: draft.definitionId,
      dimensions: toDimensionValues(draft.dimensions),
      quantity: draft.quantity,
    };

    return this.http
      .post<PieceApiResponse>(`${environment.apiUrl}/orders/${orderId}/pieces`, body)
      .pipe(
        map((response) => mapPieceResponse(response, this.statusOfOrder(orderId), draft)),
        tap((piece) => {
          this.pieces.update((current) => [...current, piece]);
          this.adjustOrderTotals(orderId, piece.quantity, piece.unitArea * piece.quantity);
        }),
      );
  }

  /**
   * Updates a piece through `PUT /orders/{order_id}/pieces/{piece_id}` (`updatePiece`) and
   * syncs the in-memory piece and the order totals once the request succeeds.
   * @param {string} pieceId - Unique identifier of the piece to update.
   * @param {PieceChanges} changes - New dimensions, unit area and quantity.
   * @returns {Observable<OrderPiece>} Stream emitting the updated piece.
   */
  updatePiece(pieceId: string, changes: PieceChanges): Observable<OrderPiece> {
    const piece = this.pieces().find((candidate) => candidate.id === pieceId);
    if (!piece) return throwError(() => new Error(`Piece ${pieceId} is not loaded.`));

    const body = {
      dimensions: toDimensionValues(changes.dimensions),
      quantity: changes.quantity,
      // TODO(api): the unit area is not in UpdatePieceRequest; it is kept as local state only.
      // unit_area: changes.unitArea,
    };

    return this.http
      .put<PieceApiResponse>(`${environment.apiUrl}/orders/${piece.orderId}/pieces/${pieceId}`, body)
      .pipe(
        map((response) => ({
          ...mapPieceResponse(response, piece.status, piece),
          unitArea: changes.unitArea,
        })),
        tap((updated) => {
          this.pieces.update((current) =>
            current.map((candidate) => (candidate.id === pieceId ? updated : candidate)),
          );
          this.adjustOrderTotals(
            piece.orderId,
            updated.quantity - piece.quantity,
            updated.unitArea * updated.quantity - piece.unitArea * piece.quantity,
          );
        }),
      );
  }

  /**
   * Deletes a piece through `DELETE /orders/{order_id}/pieces/{piece_id}` (`deletePiece`)
   * and removes it from memory, updating the order totals, once the request succeeds.
   * The caller must subscribe for the request to fire.
   * @param {string} pieceId - Unique identifier of the piece to delete.
   * @returns {Observable<void>} Stream that completes when the piece is deleted.
   */
  deletePiece(pieceId: string): Observable<void> {
    const piece = this.pieces().find((candidate) => candidate.id === pieceId);
    if (!piece) return throwError(() => new Error(`Piece ${pieceId} is not loaded.`));

    return this.http
      .delete<void>(`${environment.apiUrl}/orders/${piece.orderId}/pieces/${pieceId}`)
      .pipe(
        tap(() => {
          this.pieces.update((current) => current.filter((candidate) => candidate.id !== pieceId));
          this.adjustOrderTotals(piece.orderId, -piece.quantity, -piece.unitArea * piece.quantity);
        }),
      );
  }

  /**
   * Resolves the status of an order held in memory.
   * @param {string} orderId - Unique identifier of the order.
   * @returns {OrderStatus} The order status, `pending` when the order is not loaded.
   */
  private statusOfOrder(orderId: string): OrderStatus {
    return this.orders().find((order) => order.id === orderId)?.status ?? 'pending';
  }

  /**
   * Applies deltas to the piece count and area totals of an order.
   * @param {string} orderId - Unique identifier of the order to adjust.
   * @param {number} piecesDelta - Change in the number of pieces.
   * @param {number} areaDelta - Change in the material area, in m².
   * @returns {void}
   */
  private adjustOrderTotals(orderId: string, piecesDelta: number, areaDelta: number): void {
    this.orders.update((current) =>
      current.map((order) =>
        order.id === orderId
          ? {
              ...order,
              totalPieces: Math.max(0, order.totalPieces + piecesDelta),
              totalArea: Math.max(0, order.totalArea + areaDelta),
            }
          : order,
      ),
    );
  }
}
