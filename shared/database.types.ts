export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      canvas_courses: {
        Row: {
          canvas_course_id: number;
          class_id: string | null;
          created_at: string;
          id: string;
          is_skipped: boolean;
          name: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          canvas_course_id: number;
          class_id?: string | null;
          created_at?: string;
          id?: string;
          is_skipped?: boolean;
          name: string;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          canvas_course_id?: number;
          class_id?: string | null;
          created_at?: string;
          id?: string;
          is_skipped?: boolean;
          name?: string;
          updated_at?: string;
          user_id?: string;
        };
      };
      class_patterns: {
        Row: {
          class_id: string;
          created_at: string;
          end_time: string;
          id: string;
          kind: string;
          location: string | null;
          start_time: string;
          updated_at: string;
          user_id: string;
          weekdays: number[];
        };
        Insert: {
          class_id: string;
          created_at?: string;
          end_time: string;
          id?: string;
          kind?: string;
          location?: string | null;
          start_time: string;
          updated_at?: string;
          user_id?: string;
          weekdays: number[];
        };
        Update: {
          class_id?: string;
          created_at?: string;
          end_time?: string;
          id?: string;
          kind?: string;
          location?: string | null;
          start_time?: string;
          updated_at?: string;
          user_id?: string;
          weekdays?: number[];
        };
      };
      classes: {
        Row: {
          color: string;
          created_at: string;
          end_date: string;
          id: string;
          location: string | null;
          name: string;
          semester_id: string;
          start_date: string;
          syllabus_path: string | null;
          teacher: string | null;
          teacher_email: string | null;
          teacher_phone: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          color?: string;
          created_at?: string;
          end_date: string;
          id?: string;
          location?: string | null;
          name: string;
          semester_id: string;
          start_date: string;
          syllabus_path?: string | null;
          teacher?: string | null;
          teacher_email?: string | null;
          teacher_phone?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          color?: string;
          created_at?: string;
          end_date?: string;
          id?: string;
          location?: string | null;
          name?: string;
          semester_id?: string;
          start_date?: string;
          syllabus_path?: string | null;
          teacher?: string | null;
          teacher_email?: string | null;
          teacher_phone?: string | null;
          updated_at?: string;
          user_id?: string;
        };
      };
      coursework: {
        Row: {
          canvas_assignment_id: number | null;
          canvas_fingerprint: string | null;
          canvas_url: string | null;
          class_id: string;
          completed_at: string | null;
          created_at: string;
          details: string | null;
          due_at: string;
          duration_minutes: number | null;
          id: string;
          is_completed: boolean;
          is_edited: boolean;
          kind: string;
          progress: number | null;
          source: string;
          title: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          canvas_assignment_id?: number | null;
          canvas_fingerprint?: string | null;
          canvas_url?: string | null;
          class_id: string;
          completed_at?: string | null;
          created_at?: string;
          details?: string | null;
          due_at: string;
          duration_minutes?: number | null;
          id?: string;
          is_completed?: boolean;
          is_edited?: boolean;
          kind: string;
          progress?: number | null;
          source?: string;
          title: string;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          canvas_assignment_id?: number | null;
          canvas_fingerprint?: string | null;
          canvas_url?: string | null;
          class_id?: string;
          completed_at?: string | null;
          created_at?: string;
          details?: string | null;
          due_at?: string;
          duration_minutes?: number | null;
          id?: string;
          is_completed?: boolean;
          is_edited?: boolean;
          kind?: string;
          progress?: number | null;
          source?: string;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
      };
      events: {
        Row: {
          color: string | null;
          completed_at: string | null;
          created_at: string;
          duration_minutes: number;
          id: string;
          is_completed: boolean;
          is_edited: boolean;
          link: string | null;
          location: string | null;
          notes: string | null;
          repeat: string;
          repeat_until: string | null;
          source: string;
          starts_at: string;
          timezone: string | null;
          title: string;
          updated_at: string;
          user_id: string;
          weekdays: number[];
        };
        Insert: {
          color?: string | null;
          completed_at?: string | null;
          created_at?: string;
          duration_minutes?: number;
          id?: string;
          is_completed?: boolean;
          is_edited?: boolean;
          link?: string | null;
          location?: string | null;
          notes?: string | null;
          repeat?: string;
          repeat_until?: string | null;
          source?: string;
          starts_at: string;
          timezone?: string | null;
          title: string;
          updated_at?: string;
          user_id?: string;
          weekdays?: number[];
        };
        Update: {
          color?: string | null;
          completed_at?: string | null;
          created_at?: string;
          duration_minutes?: number;
          id?: string;
          is_completed?: boolean;
          is_edited?: boolean;
          link?: string | null;
          location?: string | null;
          notes?: string | null;
          repeat?: string;
          repeat_until?: string | null;
          source?: string;
          starts_at?: string;
          timezone?: string | null;
          title?: string;
          updated_at?: string;
          user_id?: string;
          weekdays?: number[];
        };
      };
      occurrence_completions: {
        Row: {
          class_id: string | null;
          created_at: string;
          event_id: string | null;
          id: string;
          occurrence_date: string;
          occurrence_time: string | null;
          user_id: string;
        };
        Insert: {
          class_id?: string | null;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          occurrence_date: string;
          occurrence_time?: string | null;
          user_id?: string;
        };
        Update: {
          class_id?: string | null;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          occurrence_date?: string;
          occurrence_time?: string | null;
          user_id?: string;
        };
      };
      profiles: {
        Row: {
          created_at: string;
          hidden_types: string[];
          last_canvas_sync_at: string | null;
          scratch_pad: string;
          theme: string;
          timezone: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          hidden_types?: string[];
          last_canvas_sync_at?: string | null;
          scratch_pad?: string;
          theme?: string;
          timezone?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          hidden_types?: string[];
          last_canvas_sync_at?: string | null;
          scratch_pad?: string;
          theme?: string;
          timezone?: string;
          updated_at?: string;
          user_id?: string;
        };
      };
      push_subscriptions: {
        Row: {
          auth: string;
          created_at: string;
          endpoint: string;
          id: string;
          p256dh: string;
          user_id: string;
        };
        Insert: {
          auth: string;
          created_at?: string;
          endpoint: string;
          id?: string;
          p256dh: string;
          user_id?: string;
        };
        Update: {
          auth?: string;
          created_at?: string;
          endpoint?: string;
          id?: string;
          p256dh?: string;
          user_id?: string;
        };
      };
      quick_add_batches: {
        Row: {
          created_at: string;
          id: string;
          result: Json | null;
          undone_at: string | null;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          result?: Json | null;
          undone_at?: string | null;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          result?: Json | null;
          undone_at?: string | null;
          user_id?: string;
        };
      };
      quick_add_requests: {
        Row: {
          created_at: string;
          id: string;
          result: Json | null;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id: string;
          result?: Json | null;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          result?: Json | null;
          user_id?: string;
        };
      };
      review_items: {
        Row: {
          class_id: string | null;
          coursework_id: string | null;
          created_at: string;
          decided_at: string | null;
          duplicate_of_coursework_id: string | null;
          external_key: string | null;
          fingerprint: string | null;
          id: string;
          is_likely_duplicate: boolean;
          kind: string;
          payload: Json;
          previous: Json | null;
          source: string;
          status: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          class_id?: string | null;
          coursework_id?: string | null;
          created_at?: string;
          decided_at?: string | null;
          duplicate_of_coursework_id?: string | null;
          external_key?: string | null;
          fingerprint?: string | null;
          id?: string;
          is_likely_duplicate?: boolean;
          kind: string;
          payload: Json;
          previous?: Json | null;
          source: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          class_id?: string | null;
          coursework_id?: string | null;
          created_at?: string;
          decided_at?: string | null;
          duplicate_of_coursework_id?: string | null;
          external_key?: string | null;
          fingerprint?: string | null;
          id?: string;
          is_likely_duplicate?: boolean;
          kind?: string;
          payload?: Json;
          previous?: Json | null;
          source?: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
      };
      saved_colors: {
        Row: {
          created_at: string;
          hex: string;
          id: string;
          name: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          hex: string;
          id?: string;
          name: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          hex?: string;
          id?: string;
          name?: string;
          user_id?: string;
        };
      };
      scratch_tabs: {
        Row: {
          body: string;
          color: string | null;
          created_at: string;
          id: string;
          name: string;
          position: number | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          body?: string;
          color?: string | null;
          created_at?: string;
          id?: string;
          name?: string;
          position?: number | null;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          body?: string;
          color?: string | null;
          created_at?: string;
          id?: string;
          name?: string;
          position?: number | null;
          updated_at?: string;
          user_id?: string;
        };
      };
      semesters: {
        Row: {
          created_at: string;
          end_date: string;
          id: string;
          is_archived: boolean;
          name: string;
          start_date: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          end_date: string;
          id?: string;
          is_archived?: boolean;
          name: string;
          start_date: string;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          end_date?: string;
          id?: string;
          is_archived?: boolean;
          name?: string;
          start_date?: string;
          updated_at?: string;
          user_id?: string;
        };
      };
      user_secrets: {
        Row: {
          canvas_feed_url_encrypted: string | null;
          created_at: string;
          ics_token_hash: string | null;
          quick_add_token_created_at: string | null;
          quick_add_token_hash: string | null;
          quick_add_token_last_used_at: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          canvas_feed_url_encrypted?: string | null;
          created_at?: string;
          ics_token_hash?: string | null;
          quick_add_token_created_at?: string | null;
          quick_add_token_hash?: string | null;
          quick_add_token_last_used_at?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          canvas_feed_url_encrypted?: string | null;
          created_at?: string;
          ics_token_hash?: string | null;
          quick_add_token_created_at?: string | null;
          quick_add_token_hash?: string | null;
          quick_add_token_last_used_at?: string | null;
          updated_at?: string;
          user_id?: string;
        };
      };
    };
  };
};

export type TableName = keyof Database['public']['Tables'];
export type Tables<T extends TableName> = Database['public']['Tables'][T]['Row'];
export type TablesInsert<T extends TableName> = Database['public']['Tables'][T]['Insert'];
export type TablesUpdate<T extends TableName> = Database['public']['Tables'][T]['Update'];
