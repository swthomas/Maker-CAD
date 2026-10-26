declare module 'occt-import-js' {
  interface OcctMesh { name: string; attributes: { position: { array: number[] } }; index: { array: number[] }; brep_faces?: unknown[] }
  interface OcctResult { success: boolean; meshes: OcctMesh[] }
  interface Occt { ReadStepFile(content: Uint8Array, params: unknown): OcctResult }
  export default function occtimportjs(): Promise<Occt>;
}
