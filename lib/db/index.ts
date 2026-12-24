import "server-only"

export {
  closeMongo,
  connectMongo,
  createMongoClientFromConfig,
  getMongoClient,
  isMongoConnected,
  resetMongoForTests,
} from "@/lib/db/client"
export {
  assertWritableCollection,
  COLLECTION_CATEGORIES,
  COLLECTION_NAMES,
  COLLECTION_REGISTRY,
  getCollectionEntry,
  isCollectionName,
  RESERVED_MONETIZATION_COLLECTION_NAMES,
} from "@/lib/db/collection-names"
export type {
  CollectionCategory,
  CollectionName,
  CollectionRegistryEntry,
} from "@/lib/db/collection-names"
export {
  getCollection,
  getDatabase,
  getWritableCollection,
  resolveCollectionName,
} from "@/lib/db/database"
export {
  MongoConfigurationError,
  MongoConnectionError,
  ReservedCollectionError,
  sanitizeMessage,
  sanitizeMongoError,
} from "@/lib/db/errors"
export {
  isMongoConfigurationPolicyError,
  validateMongoUriPolicy,
} from "@/lib/db/mongo-uri-policy"
export type { MongoAppEnv } from "@/lib/db/mongo-uri-policy"
export {
  ACTIVE_INDEX_MANIFEST,
  getIndexesForCollection,
  INDEX_MANIFEST,
  INDEX_MANIFEST_VERSION,
  RESERVED_INDEX_MANIFEST,
} from "@/lib/db/index-manifest"
export type { IndexDefinition, IndexKeyDirection, IndexKeySpec } from "@/lib/db/index-manifest"
export {
  assertNoIndexApplyCapability,
  INDEX_APPLY_FORBIDDEN,
  indexMetadataMatchesManifest,
  planIndexes,
} from "@/lib/db/index-planner"
export type {
  ExistingIndexMetadata,
  IndexPlanItem,
  IndexPlanResult,
  IndexPlanStatus,
} from "@/lib/db/index-planner"
export {
  InvalidIdentifierError,
  isUuidV4,
  objectIdsEqual,
  parseAuth0Subject,
  parseInternalUserId,
  parseObjectId,
  serializeObjectId,
} from "@/lib/db/object-id"
export type { Auth0Subject, InternalUserId } from "@/lib/db/object-id"
export {
  assertStrictUpdateShape,
  IDENTITY_LINK_PROJECTION,
  repositoryFailure,
  repositorySuccess,
  USER_ACCOUNT_PROJECTION,
} from "@/lib/db/repositories/repository.types"
export type {
  AllowedIdentityLinkPatch,
  AllowedUserStatusPatch,
  IdentityLinkProjection,
  IdentityLinkReadPort,
  IdentityLinkWritePort,
  IdentityPrincipalLookup,
  IdempotencyFields,
  LinkPrincipalInput,
  OwnershipFilter,
  ParticipantFilter,
  ProvisionExternalPrincipalInput,
  RepositoryContext,
  RepositoryErrorCode,
  RepositoryResult,
  StrictUpdateShape,
  UserAccountProjection,
  UserAccountReadPort,
  VersionedDocument,
} from "@/lib/db/repositories/repository.types"
