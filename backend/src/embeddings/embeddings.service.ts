import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QdrantClient } from '@qdrant/js-client-rest';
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
export class EmbeddingsService {
  private readonly logger = new Logger(EmbeddingsService.name);
  private qdrant: QdrantClient;
  private readonly collectionName: string;
  private readonly vectorSize = 384;

  private extractor: any;
  private modelLoadingPromise: Promise<void> | null = null;

  constructor(private readonly config: ConfigService) {
    const qdrantUrl = this.config.get<string>(
      'QDRANT_URL',
      'http://localhost:6333',
    );

    const apiKey = this.config.get<string>('QDRANT_API_KEY');

    this.qdrant = new QdrantClient({
      url: qdrantUrl,
      apiKey: apiKey || undefined,
    });

    this.collectionName = this.config.get<string>(
      'QDRANT_COLLECTION_NAME',
      'rag_documents',
    );

    void this.ensureCollectionExists();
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

    await this.modelLoadingPromise;
  }

  private async ensureCollectionExists(): Promise<void> {
    try {
      this.logger.log('Connecting to Qdrant...');

      const collections = await this.qdrant.getCollections();

      const exists = collections.collections.some(
        (collection) => collection.name === this.collectionName,
      );

      if (!exists) {
        await this.qdrant.createCollection(this.collectionName, {
          vectors: {
            size: this.vectorSize,
            distance: 'Cosine',
          },
          optimizers_config: {
            default_segment_number: 2,
          },
          replication_factor: 1,
        });

        this.logger.log(
          `Created Qdrant collection: ${this.collectionName}`,
        );
      } else {
        this.logger.log(
          `Qdrant collection already exists: ${this.collectionName}`,
        );
      }

      const indexFields = [
        'metadata.workspaceId',
        'documentId',
        'metadata.fileType',
      ];

      for (const field of indexFields) {
        try {
          await this.qdrant.createPayloadIndex(
            this.collectionName,
            {
              field_name: field,
              field_schema: 'keyword',
            },
          );

          this.logger.log(`Created payload index: ${field}`);
        } catch (indexError) {
          const error = indexError as Error;

          this.logger.debug(
            `Payload index ${field}: ${error.message}`,
          );
        }
      }

      this.logger.log('Qdrant initialization completed.');
    } catch (error) {
      const err = error as Error & {
        status?: number;
        response?: any;
      };

      this.logger.error(
        `Qdrant initialization failed: ${err.message}`,
      );

      this.logger.error(
        err.stack || 'No stack trace available',
      );

      if (err.response) {
        this.logger.error(
          `Qdrant response: ${JSON.stringify(err.response)}`,
        );
      }
    }
  }

  async generateEmbedding(text: string): Promise<number[]> {
    await this.ensureModelLoaded();

    const output = await this.extractor(text, {
      pooling: 'mean',
      normalize: true,
    });

    return Array.from(output.data);
  }

  async generateEmbeddings(
    texts: string[],
  ): Promise<number[][]> {
    const embeddings: number[][] = [];

    for (const text of texts) {
      const embedding = await this.generateEmbedding(text);
      embeddings.push(embedding);
    }

    return embeddings;
  }

  async upsertDocumentChunks(
    documentId: string,
    chunks: ChunkWithEmbedding[],
    documentMetadata: Record<string, any>,
  ) {
    const points = chunks.map((chunk) => ({
      id: uuidv5(
        `${documentId}_${chunk.chunkIndex}`,
        CHUNK_UUID_NAMESPACE,
      ),
      vector: chunk.embedding,
      payload: {
        documentId,
        content: chunk.content,
        chunkIndex: chunk.chunkIndex,
        pageNumber: chunk.pageNumber,
        startChar: chunk.startChar,
        endChar: chunk.endChar,
        metadata: {
          ...documentMetadata,
          ...chunk.metadata,
        },
      },
    }));

    await this.qdrant.upsert(this.collectionName, {
      wait: true,
      points,
    });

    this.logger.log(
      `Upserted ${points.length} chunks for document ${documentId}`,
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
      limit = 10,
      scoreThreshold = 0.3,
      documentIds,
      fileTypes,
    } = options;

    const queryEmbedding = await this.generateEmbedding(query);

    const filter: any = {
      must: [
        {
          key: 'metadata.workspaceId',
          match: { value: workspaceId },
        },
      ],
    };

    if (documentIds?.length) {
      filter.must.push({
        key: 'documentId',
        match: { any: documentIds },
      });
    }

    if (fileTypes?.length) {
      filter.must.push({
        key: 'metadata.fileType',
        match: { any: fileTypes },
      });
    }

    const results = await this.qdrant.search(
      this.collectionName,
      {
        vector: queryEmbedding,
        limit,
        score_threshold: scoreThreshold,
        filter,
        with_payload: true,
      },
    );

    return results.map((result) => ({
      id: result.id as string,
      score: result.score,
      content: (result.payload as any)?.content,
      documentId: (result.payload as any)?.documentId,
      documentName:
        (result.payload as any)?.metadata?.documentName ||
        'Unknown',
      pageNumber: (result.payload as any)?.pageNumber,
      chunkIndex: (result.payload as any)?.chunkIndex,
      metadata: (result.payload as any)?.metadata,
    }));
  }

  async deleteDocumentVectors(
    documentId: string,
  ): Promise<void> {
    await this.qdrant.delete(this.collectionName, {
      wait: true,
      filter: {
        must: [
          {
            key: 'documentId',
            match: { value: documentId },
          },
        ],
      },
    });

    this.logger.log(
      `Deleted vectors for document ${documentId}`,
    );
  }

  async deleteWorkspaceVectors(
    workspaceId: string,
  ): Promise<void> {
    await this.qdrant.delete(this.collectionName, {
      wait: true,
      filter: {
        must: [
          {
            key: 'metadata.workspaceId',
            match: { value: workspaceId },
          },
        ],
      },
    });

    this.logger.log(
      `Deleted vectors for workspace ${workspaceId}`,
    );
  }

  private chunk<T>(array: T[], size: number): T[][] {
    return Array.from(
      { length: Math.ceil(array.length / size) },
      (_, index) => array.slice(index * size, (index + 1) * size),
    );
  }
}
