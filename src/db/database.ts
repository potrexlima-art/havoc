import Dexie, { type Table } from 'dexie';
import type {
  DriveExportQueueRecord,
  DriveSyncMetaRecord,
} from '../lib/driveSyncTypes';
import type {
  AppSettings,
  ChatMessage,
  ClearanceRecord,
  CroquiAnnotation,
  FenceRecord,
  FieldPhoto,
  GnssTrack,
  HighwayOccupationRecord,
  ManualSketchRecord,
  NetworkSpan,
  PlacedCemigBlock,
  Project,
  PruningRecord,
  ServiceDropRecord,
  SurveyPoint,
  TechnicalSectionRecord,
  TransmissionCrossingRecord,
  VectorDrawingStroke,
} from '../types/models';

export class HavocDB extends Dexie {
  projects!: Table<Project, string>;
  points!: Table<SurveyPoint, string>;
  spans!: Table<NetworkSpan, string>;
  croquiAnnotations!: Table<CroquiAnnotation, string>;
  photos!: Table<FieldPhoto, string>;
  tracks!: Table<GnssTrack, string>;
  prunings!: Table<PruningRecord, string>;
  serviceDrops!: Table<ServiceDropRecord, string>;
  chatMessages!: Table<ChatMessage, string>;
  clearances!: Table<ClearanceRecord, string>;
  fences!: Table<FenceRecord, string>;
  manualSketches!: Table<ManualSketchRecord, string>;
  vectorDrawings!: Table<VectorDrawingStroke, string>;
  technicalSections!: Table<TechnicalSectionRecord, string>;
  highwayOccupations!: Table<HighwayOccupationRecord, string>;
  transmissionCrossings!: Table<TransmissionCrossingRecord, string>;
  cemigBlocks!: Table<PlacedCemigBlock, string>;
  settings!: Table<AppSettings, string>;
  driveSyncMeta!: Table<DriveSyncMetaRecord, string>;
  driveExportQueue!: Table<DriveExportQueueRecord, string>;

  constructor() {
    super('HavocTopografiaDB');
    this.version(1).stores({
      projects: 'id, name, updatedAt',
      points: 'id, projectId, sequenceNumber, code, status, updatedAt',
      spans: 'id, projectId, fromPointId, toPointId, status',
      croquiAnnotations: 'id, projectId, type',
      photos: 'id, projectId, pointId, createdAt',
      tracks: 'id, projectId, startedAt',
      prunings: 'id, projectId, pointId, pruningType',
      serviceDrops: 'id, projectId, pointId, phase',
      chatMessages: 'id, projectId, createdAt',
      settings: 'id',
    });
    this.version(2).stores({
      projects: 'id, name, updatedAt',
      points: 'id, projectId, sequenceNumber, code, status, updatedAt',
      spans: 'id, projectId, fromPointId, toPointId, status',
      croquiAnnotations: 'id, projectId, type',
      photos: 'id, projectId, pointId, createdAt',
      tracks: 'id, projectId, startedAt',
      prunings: 'id, projectId, pointId, pruningType',
      serviceDrops: 'id, projectId, pointId, phase',
      chatMessages: 'id, projectId, createdAt',
      clearances: 'id, projectId, situationNumber, updatedAt',
      settings: 'id',
    });
    this.version(3).stores({
      projects: 'id, name, updatedAt',
      points: 'id, projectId, sequenceNumber, code, status, updatedAt',
      spans: 'id, projectId, fromPointId, toPointId, status',
      croquiAnnotations: 'id, projectId, type',
      photos: 'id, projectId, pointId, createdAt',
      tracks: 'id, projectId, startedAt',
      prunings: 'id, projectId, pointId, pruningType',
      serviceDrops: 'id, projectId, pointId, phase',
      chatMessages: 'id, projectId, createdAt',
      clearances: 'id, projectId, situationNumber, updatedAt',
      fences: 'id, projectId, fromPointId, toPointId, fenceType, status',
      settings: 'id',
    });
    this.version(4).stores({
      projects: 'id, name, updatedAt',
      points: 'id, projectId, sequenceNumber, code, status, updatedAt',
      spans: 'id, projectId, fromPointId, toPointId, status',
      croquiAnnotations: 'id, projectId, type',
      photos: 'id, projectId, pointId, createdAt',
      tracks: 'id, projectId, startedAt',
      prunings: 'id, projectId, pointId, pruningType',
      serviceDrops: 'id, projectId, pointId, phase',
      chatMessages: 'id, projectId, createdAt',
      clearances: 'id, projectId, situationNumber, updatedAt',
      fences: 'id, projectId, fromPointId, toPointId, fenceType, status',
      manualSketches: 'id, projectId, linkedPointId, linkedSpanId, createdAt',
      settings: 'id',
    });
    this.version(5).stores({
      projects: 'id, name, updatedAt',
      points: 'id, projectId, sequenceNumber, code, status, updatedAt',
      spans: 'id, projectId, fromPointId, toPointId, status',
      croquiAnnotations: 'id, projectId, type',
      photos: 'id, projectId, pointId, createdAt',
      tracks: 'id, projectId, startedAt',
      prunings: 'id, projectId, pointId, pruningType',
      serviceDrops: 'id, projectId, pointId, phase',
      chatMessages: 'id, projectId, createdAt',
      clearances: 'id, projectId, situationNumber, updatedAt',
      fences: 'id, projectId, fromPointId, toPointId, fenceType, status',
      manualSketches: 'id, projectId, linkedPointId, linkedSpanId, createdAt',
      vectorDrawings: 'id, projectId, layer, createdAt',
      technicalSections: 'id, projectId, createdAt',
      highwayOccupations: 'id, projectId, updatedAt',
      transmissionCrossings: 'id, projectId, updatedAt',
      settings: 'id',
    });
    this.version(6).stores({
      projects: 'id, name, updatedAt',
      points: 'id, projectId, sequenceNumber, code, status, updatedAt',
      spans: 'id, projectId, fromPointId, toPointId, status',
      croquiAnnotations: 'id, projectId, type',
      photos: 'id, projectId, pointId, createdAt',
      tracks: 'id, projectId, startedAt',
      prunings: 'id, projectId, pointId, pruningType',
      serviceDrops: 'id, projectId, pointId, phase',
      chatMessages: 'id, projectId, createdAt',
      clearances: 'id, projectId, situationNumber, updatedAt',
      fences: 'id, projectId, fromPointId, toPointId, fenceType, status',
      manualSketches: 'id, projectId, linkedPointId, linkedSpanId, createdAt',
      vectorDrawings: 'id, projectId, layer, createdAt',
      technicalSections: 'id, projectId, createdAt',
      highwayOccupations: 'id, projectId, updatedAt',
      transmissionCrossings: 'id, projectId, updatedAt',
      cemigBlocks: 'id, projectId, kind, status',
      settings: 'id',
    });
    this.version(7).stores({
      projects: 'id, name, updatedAt',
      points: 'id, projectId, sequenceNumber, code, status, updatedAt',
      spans: 'id, projectId, fromPointId, toPointId, status',
      croquiAnnotations: 'id, projectId, type',
      photos: 'id, projectId, pointId, createdAt',
      tracks: 'id, projectId, startedAt',
      prunings: 'id, projectId, pointId, pruningType',
      serviceDrops: 'id, projectId, pointId, phase',
      chatMessages: 'id, projectId, createdAt',
      clearances: 'id, projectId, situationNumber, updatedAt',
      fences: 'id, projectId, fromPointId, toPointId, fenceType, status',
      manualSketches: 'id, projectId, linkedPointId, linkedSpanId, createdAt',
      vectorDrawings: 'id, projectId, layer, createdAt',
      technicalSections: 'id, projectId, createdAt',
      highwayOccupations: 'id, projectId, updatedAt',
      transmissionCrossings: 'id, projectId, updatedAt',
      cemigBlocks: 'id, projectId, kind, status',
      settings: 'id',
      driveSyncMeta: 'projectId, lastSyncStatus, updatedAt',
      driveExportQueue: 'id, projectId, status, createdAt',
    });
  }
}

export const db = new HavocDB();
