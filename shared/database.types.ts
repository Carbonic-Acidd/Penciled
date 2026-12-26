
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "canvas_courses": {
                  Row: {
                    "canvas_course_id": number,"class_id": string | null,"created_at": string,"id": string,"is_skipped": boolean,"name": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "canvas_course_id": number,"class_id"?: string | null,"created_at"?: string,"id"?: string,"is_skipped"?: boolean,"name": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "canvas_course_id"?: number,"class_id"?: string | null,"created_at"?: string,"id"?: string,"is_skipped"?: boolean,"name"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "canvas_courses_class_id_user_id_fkey"
      columns: ["class_id","user_id"]
isOneToOne: false
      referencedRelation: "classes"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"class_patterns": {
                  Row: {
                    "class_id": string,"created_at": string,"end_time": string,"id": string,"kind": string,"location": string | null,"start_time": string,"updated_at": string,"user_id": string,"weekdays": (number)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "class_id": string,"created_at"?: string,"end_time": string,"id"?: string,"kind"?: string,"location"?: string | null,"start_time": string,"updated_at"?: string,"user_id"?: string,"weekdays": (number)[]
                  }
                  Update: {
                    "class_id"?: string,"created_at"?: string,"end_time"?: string,"id"?: string,"kind"?: string,"location"?: string | null,"start_time"?: string,"updated_at"?: string,"user_id"?: string,"weekdays"?: (number)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "class_patterns_class_id_user_id_fkey"
      columns: ["class_id","user_id"]
isOneToOne: false
      referencedRelation: "classes"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"classes": {
                  Row: {
                    "color": string,"created_at": string,"end_date": string,"grade_weights": Json | null,"id": string,"location": string | null,"name": string,"semester_id": string,"start_date": string,"syllabus_path": string | null,"teacher": string | null,"teacher_email": string | null,"teacher_phone": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string,"created_at"?: string,"end_date": string,"grade_weights"?: Json | null,"id"?: string,"location"?: string | null,"name": string,"semester_id": string,"start_date": string,"syllabus_path"?: string | null,"teacher"?: string | null,"teacher_email"?: string | null,"teacher_phone"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "color"?: string,"created_at"?: string,"end_date"?: string,"grade_weights"?: Json | null,"id"?: string,"location"?: string | null,"name"?: string,"semester_id"?: string,"start_date"?: string,"syllabus_path"?: string | null,"teacher"?: string | null,"teacher_email"?: string | null,"teacher_phone"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "classes_semester_id_user_id_fkey"
      columns: ["semester_id","user_id"]
isOneToOne: false
      referencedRelation: "semesters"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"coursework": {
                  Row: {
                    "canvas_assignment_id": number | null,"canvas_fingerprint": string | null,"canvas_url": string | null,"class_id": string,"completed_at": string | null,"created_at": string,"details": string | null,"due_at": string,"duration_minutes": number | null,"id": string,"is_completed": boolean,"is_edited": boolean,"kind": string,"progress": number | null,"score": number | null,"source": string,"title": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "canvas_assignment_id"?: number | null,"canvas_fingerprint"?: string | null,"canvas_url"?: string | null,"class_id": string,"completed_at"?: string | null,"created_at"?: string,"details"?: string | null,"due_at": string,"duration_minutes"?: number | null,"id"?: string,"is_completed"?: boolean,"is_edited"?: boolean,"kind": string,"progress"?: number | null,"score"?: number | null,"source"?: string,"title": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "canvas_assignment_id"?: number | null,"canvas_fingerprint"?: string | null,"canvas_url"?: string | null,"class_id"?: string,"completed_at"?: string | null,"created_at"?: string,"details"?: string | null,"due_at"?: string,"duration_minutes"?: number | null,"id"?: string,"is_completed"?: boolean,"is_edited"?: boolean,"kind"?: string,"progress"?: number | null,"score"?: number | null,"source"?: string,"title"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "coursework_class_id_user_id_fkey"
      columns: ["class_id","user_id"]
isOneToOne: false
      referencedRelation: "classes"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"events": {
                  Row: {
                    "color": string | null,"completed_at": string | null,"created_at": string,"duration_minutes": number,"id": string,"is_completed": boolean,"is_edited": boolean,"link": string | null,"location": string | null,"notes": string | null,"repeat": string,"repeat_until": string | null,"source": string,"starts_at": string,"timezone": string | null,"title": string,"updated_at": string,"user_id": string,"weekdays": (number)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string | null,"completed_at"?: string | null,"created_at"?: string,"duration_minutes"?: number,"id"?: string,"is_completed"?: boolean,"is_edited"?: boolean,"link"?: string | null,"location"?: string | null,"notes"?: string | null,"repeat"?: string,"repeat_until"?: string | null,"source"?: string,"starts_at": string,"timezone"?: string | null,"title": string,"updated_at"?: string,"user_id"?: string,"weekdays"?: (number)[]
                  }
                  Update: {
                    "color"?: string | null,"completed_at"?: string | null,"created_at"?: string,"duration_minutes"?: number,"id"?: string,"is_completed"?: boolean,"is_edited"?: boolean,"link"?: string | null,"location"?: string | null,"notes"?: string | null,"repeat"?: string,"repeat_until"?: string | null,"source"?: string,"starts_at"?: string,"timezone"?: string | null,"title"?: string,"updated_at"?: string,"user_id"?: string,"weekdays"?: (number)[]
                  }
                  Relationships: [
                    
                  ]
                },"occurrence_completions": {
                  Row: {
                    "class_id": string | null,"created_at": string,"event_id": string | null,"id": string,"occurrence_date": string,"occurrence_time": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "class_id"?: string | null,"created_at"?: string,"event_id"?: string | null,"id"?: string,"occurrence_date": string,"occurrence_time"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "class_id"?: string | null,"created_at"?: string,"event_id"?: string | null,"id"?: string,"occurrence_date"?: string,"occurrence_time"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "occurrence_completions_class_id_user_id_fkey"
      columns: ["class_id","user_id"]
isOneToOne: false
      referencedRelation: "classes"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "occurrence_completions_event_id_user_id_fkey"
      columns: ["event_id","user_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"hidden_types": (string)[],"last_canvas_sync_at": string | null,"scratch_pad": string,"theme": string,"timezone": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"hidden_types"?: (string)[],"last_canvas_sync_at"?: string | null,"scratch_pad"?: string,"theme"?: string,"timezone"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"hidden_types"?: (string)[],"last_canvas_sync_at"?: string | null,"scratch_pad"?: string,"theme"?: string,"timezone"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string,"created_at": string,"endpoint": string,"id": string,"p256dh": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth": string,"created_at"?: string,"endpoint": string,"id"?: string,"p256dh": string,"user_id"?: string
                  }
                  Update: {
                    "auth"?: string,"created_at"?: string,"endpoint"?: string,"id"?: string,"p256dh"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"quick_add_batches": {
                  Row: {
                    "created_at": string,"id": string,"result": Json | null,"undone_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"result"?: Json | null,"undone_at"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"result"?: Json | null,"undone_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"quick_add_requests": {
                  Row: {
                    "created_at": string,"id": string,"result": Json | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id": string,"result"?: Json | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"result"?: Json | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"review_items": {
                  Row: {
                    "class_id": string | null,"coursework_id": string | null,"created_at": string,"decided_at": string | null,"duplicate_of_coursework_id": string | null,"external_key": string | null,"fingerprint": string | null,"id": string,"is_likely_duplicate": boolean,"kind": string,"payload": NonNullable<Json>,"previous": Json | null,"source": string,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "class_id"?: string | null,"coursework_id"?: string | null,"created_at"?: string,"decided_at"?: string | null,"duplicate_of_coursework_id"?: string | null,"external_key"?: string | null,"fingerprint"?: string | null,"id"?: string,"is_likely_duplicate"?: boolean,"kind": string,"payload": NonNullable<Json>,"previous"?: Json | null,"source": string,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "class_id"?: string | null,"coursework_id"?: string | null,"created_at"?: string,"decided_at"?: string | null,"duplicate_of_coursework_id"?: string | null,"external_key"?: string | null,"fingerprint"?: string | null,"id"?: string,"is_likely_duplicate"?: boolean,"kind"?: string,"payload"?: NonNullable<Json>,"previous"?: Json | null,"source"?: string,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "review_items_class_id_user_id_fkey"
      columns: ["class_id","user_id"]
isOneToOne: false
      referencedRelation: "classes"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "review_items_coursework_id_user_id_fkey"
      columns: ["coursework_id","user_id"]
isOneToOne: false
      referencedRelation: "coursework"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "review_items_duplicate_of_coursework_id_user_id_fkey"
      columns: ["duplicate_of_coursework_id","user_id"]
isOneToOne: false
      referencedRelation: "coursework"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"saved_colors": {
                  Row: {
                    "created_at": string,"hex": string,"id": string,"name": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"hex": string,"id"?: string,"name": string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"hex"?: string,"id"?: string,"name"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"scratch_tabs": {
                  Row: {
                    "body": string,"color": string | null,"created_at": string,"id": string,"name": string,"position": number | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string,"color"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"position"?: number | null,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "body"?: string,"color"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"position"?: number | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"semesters": {
                  Row: {
                    "created_at": string,"end_date": string,"id": string,"is_archived": boolean,"name": string,"start_date": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"end_date": string,"id"?: string,"is_archived"?: boolean,"name": string,"start_date": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"end_date"?: string,"id"?: string,"is_archived"?: boolean,"name"?: string,"start_date"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"user_secrets": {
                  Row: {
                    "canvas_feed_url_encrypted": string | null,"created_at": string,"ics_token_hash": string | null,"quick_add_token_created_at": string | null,"quick_add_token_hash": string | null,"quick_add_token_last_used_at": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "canvas_feed_url_encrypted"?: string | null,"created_at"?: string,"ics_token_hash"?: string | null,"quick_add_token_created_at"?: string | null,"quick_add_token_hash"?: string | null,"quick_add_token_last_used_at"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "canvas_feed_url_encrypted"?: string | null,"created_at"?: string,"ics_token_hash"?: string | null,"quick_add_token_created_at"?: string | null,"quick_add_token_hash"?: string | null,"quick_add_token_last_used_at"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "approve_review_item":
{ Args: { "change": Json,"item_id": string,"new_payload": Json }; Returns: boolean
                           },
"change_coursework":
{ Args: { "change": Json,"work_id": string }; Returns: undefined
                           },
"change_teacher":
{ Args: { "change": Json,"of_class": string }; Returns: undefined
                           },
"undo_review_item":
{ Args: { "item_id": string,"was": string }; Returns: boolean
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
