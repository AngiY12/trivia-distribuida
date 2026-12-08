import { randomUUID } from 'node:crypto';
import { isServiceError, ServiceError } from '../errors';

export interface QueueMessage<T = unknown> {
  topic: string;
  payload: T;
  correlationId?: string;
  replyTo?: string;
  timestamp: number;
}

export type QueueSubscriber<T = unknown> = (
  payload: T,
  message: QueueMessage<T>,
) => void | Promise<void>;

export type QueueRequestHandler<TReq = unknown, TRes = unknown> = (
  payload: TReq,
  message: QueueMessage<TReq>,
) => TRes | Promise<TRes>;

export type QueueErrorHandler = (error: unknown, topic: string) => void;

export interface MessageQueue {
  publish<T>(topic: string, payload: T): Promise<void>;
  subscribe<T>(topic: string, handler: QueueSubscriber<T>): () => void;
  request<TReq, TRes>(topic: string, payload: TReq, timeoutMs?: number): Promise<TRes>;
  handle<TReq, TRes>(topic: string, handler: QueueRequestHandler<TReq, TRes>): void;
  close(): void;
}

interface PendingRequest {
  reject: (reason: unknown) => void;
  timeout: NodeJS.Timeout;
  unsubscribe: (() => void) | null;
}

interface ReplyEnvelope {
  ok: boolean;
  payload?: unknown;
  error?: QueueErrorDto;
}

interface QueueErrorDto {
  code: string;
  message: string;
  status: number;
  details?: unknown;
}

function serialize<T>(value: T): T {
  const json = JSON.stringify(value);
  return json === undefined ? (undefined as T) : (JSON.parse(json) as T);
}

function errorToDto(error: unknown): QueueErrorDto {
  if (isServiceError(error)) {
    return {
      code: error.code,
      message: error.message,
      status: error.status,
      details: error.details,
    };
  }
  if (error instanceof Error) {
    return { code: 'INTERNAL_ERROR', message: error.message, status: 500 };
  }
  return { code: 'INTERNAL_ERROR', message: String(error), status: 500 };
}

function deserializeError(dto: QueueErrorDto): ServiceError {
  return new ServiceError(dto.message, dto.code, dto.status, dto.details);
}

/**
 * Cola virtual en proceso con semántica de broker:
 *  - Pub/Sub por tópico.
 *  - Request/Reply con correlationId y replyTo.
 *  - Mensajes serializados a JSON plano.
 *  - Entrega asíncrona real (setImmediate + promesas).
 *
 * No comparte modelos ni lógica de los servicios: solo transporta DTOs.
 */
export class VirtualMessageQueue implements MessageQueue {
  private readonly subscribers = new Map<string, Set<QueueSubscriber<unknown>>>();
  private readonly handlers = new Map<string, QueueRequestHandler<unknown, unknown>>();
  private readonly pending = new Map<string, PendingRequest>();

  constructor(private readonly onError?: QueueErrorHandler) {}

  async publish<T>(topic: string, payload: T): Promise<void> {
    await this.dispatch({
      topic,
      payload: serialize(payload),
      timestamp: Date.now(),
    });
  }

  subscribe<T>(topic: string, handler: QueueSubscriber<T>): () => void {
    const set = this.subscribers.get(topic) ?? new Set<QueueSubscriber<unknown>>();
    set.add(handler as QueueSubscriber<unknown>);
    this.subscribers.set(topic, set);

    return () => {
      set.delete(handler as QueueSubscriber<unknown>);
      if (set.size === 0) this.subscribers.delete(topic);
    };
  }

  request<TReq, TRes>(topic: string, payload: TReq, timeoutMs = 5000): Promise<TRes> {
    return new Promise<TRes>((resolve, reject) => {
      const correlationId = randomUUID();
      const replyTopic = `__reply.${correlationId}`;
      let timeout: NodeJS.Timeout | null = null;
      let unsubscribe: (() => void) | null = null;

      const cleanup = (): void => {
        if (timeout) clearTimeout(timeout);
        if (unsubscribe) unsubscribe();
        this.pending.delete(correlationId);
      };

      timeout = setTimeout(() => {
        cleanup();
        reject(
          new ServiceError(
            `Tiempo de espera agotado en el tópico ${topic}`,
            'QUEUE_TIMEOUT',
            504,
          ),
        );
      }, timeoutMs);

      unsubscribe = this.subscribe<ReplyEnvelope>(replyTopic, (reply) => {
        cleanup();
        if (reply.ok) {
          resolve(reply.payload as TRes);
          return;
        }
        reject(deserializeError(reply.error ?? {
          code: 'INTERNAL_ERROR',
          message: 'Respuesta de error inválida',
          status: 500,
        }));
      });

      this.pending.set(correlationId, { reject, timeout, unsubscribe });

      void this.dispatch({
        topic,
        payload: serialize(payload),
        correlationId,
        replyTo: replyTopic,
        timestamp: Date.now(),
      }).catch((error: unknown) => {
        cleanup();
        reject(error);
      });
    });
  }

  handle<TReq, TRes>(topic: string, handler: QueueRequestHandler<TReq, TRes>): void {
    if (this.handlers.has(topic)) {
      throw new Error(`Ya existe un handler para el tópico ${topic}`);
    }
    this.handlers.set(topic, handler as QueueRequestHandler<unknown, unknown>);
  }

  close(): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timeout);
      pending.unsubscribe?.();
      pending.reject(new ServiceError('La cola virtual fue cerrada', 'QUEUE_CLOSED', 503));
    }
    this.pending.clear();
    this.subscribers.clear();
    this.handlers.clear();
  }

  private async dispatch(message: QueueMessage): Promise<void> {
    await new Promise<void>((resolve) => setImmediate(resolve));

    const subscribers = [...(this.subscribers.get(message.topic) ?? [])];
    for (const subscriber of subscribers) {
      try {
        await subscriber(message.payload, message);
      } catch (error) {
        this.onError?.(error, message.topic);
      }
    }

    const handler = this.handlers.get(message.topic);
    if (!handler || !message.replyTo) return;

    try {
      const result = await handler(message.payload, message);
      await this.dispatch({
        topic: message.replyTo,
        payload: serialize<ReplyEnvelope>({ ok: true, payload: result }),
        timestamp: Date.now(),
      });
    } catch (error) {
      if (!isServiceError(error) || error.status >= 500) {
        this.onError?.(error, message.topic);
      }
      await this.dispatch({
        topic: message.replyTo,
        payload: serialize<ReplyEnvelope>({ ok: false, error: errorToDto(error) }),
        timestamp: Date.now(),
      });
    }
  }
}
