import {Injectable,Logger,OnModuleInit,} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {MilvusClient, DataType,} from '@zilliz/milvus2-sdk-node';
import { v5 as uuidv5 } from 'uuid';

const CHUNK_UUID_NAMESPACE =
  '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

export interface ChunkWithEmbedding {
  content: string;
  embedding: number[];
  chunkIndex: number;
  pageNumber?: number;
  startChar?: number;
  endChar?: number;
  metadata?: Record<string, any>;
}

export interface SearchResult {
  id: string;
  score: number;
  content: string;
  documentId: string;
  documentName: string;
  pageNumber?: number;
  chunkIndex: number;
  metadata?: Record<string, any>;
}

@Injectable()
export class EmbeddingsService implements OnModuleInit {
  private readonly logger = new Logger(EmbeddingsService.name);

  private readonly milvus: MilvusClient;
  private readonly collectionName: string;
  private readonly vectorSize = 384;

  private extractor: any;
  private modelLoadingPromise: Promise<void> | null = null;

  constructor(private readonly config: ConfigService) {
    const address = this.config.get<string>('MILVUS_ADDRESS');
    const token = this.config.get<string>('MILVUS_TOKEN');

    if (!address || !token) {
      throw new Error(
        'MILVUS_ADDRESS and MILVUS_TOKEN must be configured.',
      );
    }

    this.collectionName = this.config.get<string>(
      'MILVUS_COLLECTION_NAME',
      'rag_documents',
    );

    this.logger.log(`Zilliz endpoint configured: ${address}`);
    this.logger.log(`Milvus collection: ${this.collectionName}`);

    this.milvus = new MilvusClient({
      address,
      token,
    });
  }

  async onModuleInit(): Promise<void> {
    await this.ensureCollectionExists();
  }

  private logErrorDetails(message: string, error: unknown): void {
    if (error instanceof Error) {
      this.logger.error(`${message}: ${error.message}`);

      if (error.stack) {
        this.logger.error(error.stack);
      }

      const cause = (error as Error & { cause?: unknown }).cause;

      if (cause instanceof Error) {
        this.logger.error(`Underlying cause: ${cause.message}`);
      }
    } else {
      this.logger.error(`${message}: ${String(error)}`);
    }
  }

  private async ensureModelLoaded(): Promise<void> {
    if (this.extractor) return;

    if (!this.modelLoadingPromise) {
      this.modelLoadingPromise = (async () => {
        this.logger.log('Loading Xenova embedding model...');

        const { pipeline } = await (
          eval('import("@xenova/transformers")') as Promise<
            typeof import('@xenova/transformers')
          >
        );

        this.extractor = await pipeline(
          'feature-extraction',
          'Xenova/all-MiniLM-L6-v2',
        );

        this.logger.log('Xenova model loaded successfully!');
      })();
    }

    try {
      await this.modelLoadingPromise;
    } catch (error) {
      this.modelLoadingPromise = null;
      this.logErrorDetails('Xenova model loading failed', error);
      throw error;
    }
  }

  private async ensureCollectionExists(): Promise<void> {
    try {
      this.logger.log('Connecting to Zilliz Cloud...');

      await this.milvus.connectPromise;

      const response = await this.milvus.hasCollection({
        collection_name: this.collectionName,
      });

      if (!response.value) {
        await this.milvus.createCollection({
          collection_name: this.collectionName,
          fields: [
            {
              name: 'id',
              data_type: DataType.VarChar,
              is_primary_key: true,
              type_params: { max_length: '64' },
            },
            {
              name: 'embedding',
              data_type: DataType.FloatVector,
              type_params: { dim: String(this.vectorSize) },
            },
            {
              name: 'documentId',
              data_type: DataType.VarChar,
              type_params: { max_length: '256' },
            },
            {
              name: 'content',
              data_type: DataType.VarChar,
              type_params: { max_length: '65535' },
            },
            {
              name: 'chunkIndex',
              data_type: DataType.Int64,
            },
            {
              name: 'pageNumber',
              data_type: DataType.Int64,
            },
            {
              name: 'startChar',
              data_type: DataType.Int64,
            },
            {
              name: 'endChar',
              data_type: DataType.Int64,
            },
            {
              name: 'workspaceId',
              data_type: DataType.VarChar,
              type_params: { max_length: '256' },
            },
            {
              name: 'fileType',
              data_type: DataType.VarChar,
              type_params: { max_length: '256' },
            },
            {
              name: 'documentName',
              data_type: DataType.VarChar,
              type_params: { max_length: '1024' },
            },
            {
              name: 'metadata',
              data_type: DataType.JSON,
            },
          ],
        });

        this.logger.log(
          `Created Milvus collection: ${this.collectionName}`,
        );

        await this.milvus.createIndex({
          collection_name: this.collectionName,
          field_name: 'embedding',
          index_type: 'AUTOINDEX',
          metric_type: 'COSINE',
        });
      } else {
        this.logger.log(
          `Milvus collection already exists: ${this.collectionName}`,
        );
      }

      await this.milvus.loadCollectionSync({
        collection_name: this.collectionName,
      });

      this.logger.log('Zilliz Cloud initialization completed.');
    } catch (error) {
      this.logErrorDetails('Milvus initialization failed', error);
      throw error;
    }
  }

  async generateEmbedding(text: string): Promise<number[]> {
    await this.ensureModelLoaded();

    const output = await this.extractor(text, {
      pooling: 'mean',
      normalize: true,
    });

    return Array.from(output.data) as number[];
  }

  async generateEmbeddings(texts: string[]): Promise<number[][]> {
    const embeddings: number[][] = [];

    for (const text of texts) {
      embeddings.push(await this.generateEmbedding(text));
    }

    return embeddings;
  }

  async upsertDocumentChunks(
    documentId: string,
    chunks: ChunkWithEmbedding[],
    documentMetadata: Record<string, any>,
  ): Promise<void> {
    if (!chunks.length) {
      this.logger.warn(`No chunks received for document ${documentId}`);
      return;
    }

    const rows = chunks.map((chunk) => {
      if (chunk.embedding.length !== this.vectorSize) {
        throw new Error(
          `Invalid embedding size for chunk ${chunk.chunkIndex}. Expected ${this.vectorSize}, received ${chunk.embedding.length}`,
        );
      }

      const metadata = {
        ...documentMetadata,
        ...chunk.metadata,
      };

      return {
        id: uuidv5(
          `${documentId}_${chunk.chunkIndex}`,
          CHUNK_UUID_NAMESPACE,
        ),
        embedding: chunk.embedding,
        documentId,
        content: chunk.content,
        chunkIndex: chunk.chunkIndex,
        pageNumber: chunk.pageNumber ?? -1,
        startChar: chunk.startChar ?? -1,
        endChar: chunk.endChar ?? -1,
        workspaceId: String(metadata.workspaceId || ''),
        fileType: String(metadata.fileType || ''),
        documentName: String(metadata.documentName || 'Unknown'),
        metadata,
      };
    });

    const result = await this.milvus.upsert({
      collection_name: this.collectionName,
      data: rows,
    });

    if (result.status?.code !== 0) {
      throw new Error(
        `Milvus upsert failed: ${result.status?.reason || 'Unknown error'}`,
      );
    }

    this.logger.log(
      `Upserted ${rows.length} chunks for document ${documentId}`,
    );
  }

  async searchSimilar(
    query: string,
    workspaceId: string,
    options: {
      limit?: number;
      scoreThreshold?: number;
      documentIds?: string[];
      fileTypes?: string[];
    } = {},
  ): Promise<SearchResult[]> {
    const {
      limit = 8,
      scoreThreshold = 0.35,
      documentIds,
      fileTypes,
    } = options;

    const queryEmbedding = await this.generateEmbedding(query);

    const escapeValue = (value: string) =>
      JSON.stringify(value);

    const conditions = [
      `workspaceId == ${escapeValue(workspaceId)}`,
    ];

    if (documentIds?.length) {
      conditions.push(
        `documentId in [${documentIds.map(escapeValue).join(', ')}]`,
      );
    }

    if (fileTypes?.length) {
      conditions.push(
        `fileType in [${fileTypes.map(escapeValue).join(', ')}]`,
      );
    }

    const response = await this.milvus.search({
      collection_name: this.collectionName,
      data: [queryEmbedding],
      anns_field: 'embedding',
      limit,
      filter: conditions.join(' && '),
      output_fields: [
        'documentId',
        'content',
        'chunkIndex',
        'pageNumber',
        'documentName',
        'metadata',
        'workspaceId',
        'fileType',
        'startChar',
        'endChar',
      ],
    });

    // Temporary debugging log
    this.logger.log(
      `MILVUS SEARCH RESPONSE: ${JSON.stringify(response, null, 2)}`,
    );

    const hits = (response as any)?.[0] || [];

    this.logger.log(
      `MILVUS SEARCH HITS COUNT: ${hits.length}`,
    );

    return hits
      .filter((hit: any) => Number(hit.distance) >= scoreThreshold)
      .map((hit: any) => {
        const entity = hit.entity || {};

        return {
          id: String(hit.id),
          score: Number(hit.distance),
          content: entity.content || '',
          documentId: entity.documentId || '',
          documentName: entity.documentName || 'Unknown',
          pageNumber:
            Number(entity.pageNumber) >= 0
              ? Number(entity.pageNumber)
              : undefined,
          chunkIndex: Number(entity.chunkIndex ?? 0),
          metadata: entity.metadata || {},
        };
      });
  }

  async deleteDocumentVectors(documentId: string): Promise<void> {
    const result = await this.milvus.delete({
      collection_name: this.collectionName,
      filter: `documentId == ${JSON.stringify(documentId)}`,
    });

    if (result.status?.code !== 0) {
      throw new Error(
        `Milvus document deletion failed: ${result.status?.reason}`,
      );
    }

    this.logger.log(`Deleted vectors for document ${documentId}`);
  }

  async deleteWorkspaceVectors(workspaceId: string): Promise<void> {
    const result = await this.milvus.delete({
      collection_name: this.collectionName,
      filter: `workspaceId == ${JSON.stringify(workspaceId)}`,
    });

    if (result.status?.code !== 0) {
      throw new Error(
        `Milvus workspace deletion failed: ${result.status?.reason}`,
      );
    }

    this.logger.log(`Deleted vectors for workspace ${workspaceId}`);
  }

  private chunk<T>(array: T[], size: number): T[][] {
    return Array.from(
      { length: Math.ceil(array.length / size) },
      (_, index) => array.slice(index * size, (index + 1) * size),
    );
  }
}
