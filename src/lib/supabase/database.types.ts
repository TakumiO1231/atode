export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      allocations: {
        Row: {
          event_id: string
          expense_id: string
          fixed_yen: number | null
          member_id: string
          round_id: string
          weight: number | null
          yen: number
        }
        ComputedFields: never
        Insert: {
          event_id: string
          expense_id: string
          fixed_yen?: number | null
          member_id: string
          round_id: string
          weight?: number | null
          yen: number
        }
        Update: {
          event_id?: string
          expense_id?: string
          fixed_yen?: number | null
          member_id?: string
          round_id?: string
          weight?: number | null
          yen?: number
        }
        Relationships: [
          {
            foreignKeyName: "allocations_event_id_round_id_expense_id_fkey"
            columns: ["event_id", "round_id", "expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["event_id", "round_id", "id"]
          },
          {
            foreignKeyName: "allocations_event_id_round_id_member_id_fkey"
            columns: ["event_id", "round_id", "member_id"]
            isOneToOne: false
            referencedRelation: "round_members"
            referencedColumns: ["event_id", "round_id", "member_id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_member_id: string | null
          changes: NonNullable<Json>
          created_at: string
          entry_no: number
          event_id: string
          id: string
          summary: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_member_id?: string | null
          changes?: NonNullable<Json>
          created_at?: string
          entry_no: number
          event_id: string
          id?: string
          summary: string
        }
        Update: {
          action?: string
          actor_member_id?: string | null
          changes?: NonNullable<Json>
          created_at?: string
          entry_no?: number
          event_id?: string
          id?: string
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_event_id_actor_member_id_fkey"
            columns: ["event_id", "actor_member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["event_id", "id"]
          },
          {
            foreignKeyName: "audit_logs_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          closed_at: string | null
          created_at: string
          id: string
          invite_code: string
          invite_paused: boolean
          title: string
          version: number
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          id?: string
          invite_code?: string
          invite_paused?: boolean
          title: string
          version?: number
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          id?: string
          invite_code?: string
          invite_paused?: boolean
          title?: string
          version?: number
        }
        Relationships: []
      }
      expenses: {
        Row: {
          created_at: string
          event_id: string
          id: string
          remainder_member_id: string | null
          round_id: string
          rounding_mode: string
          rounding_unit: number
          slot: number
          title: string
          total_yen: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          id?: string
          remainder_member_id?: string | null
          round_id: string
          rounding_mode?: string
          rounding_unit?: number
          slot: number
          title: string
          total_yen: number
        }
        Update: {
          created_at?: string
          event_id?: string
          id?: string
          remainder_member_id?: string | null
          round_id?: string
          rounding_mode?: string
          rounding_unit?: number
          slot?: number
          title?: string
          total_yen?: number
        }
        Relationships: [
          {
            foreignKeyName: "expenses_event_id_round_id_fkey"
            columns: ["event_id", "round_id"]
            isOneToOne: false
            referencedRelation: "rounds"
            referencedColumns: ["event_id", "id"]
          },
          {
            foreignKeyName: "expenses_event_id_round_id_remainder_member_id_fkey"
            columns: ["event_id", "round_id", "remainder_member_id"]
            isOneToOne: false
            referencedRelation: "round_members"
            referencedColumns: ["event_id", "round_id", "member_id"]
          },
        ]
      }
      groups: {
        Row: {
          event_id: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          id?: string
          name: string
        }
        Update: {
          event_id?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "groups_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      members: {
        Row: {
          claim_key: string | null
          display_name: string
          event_id: string
          group_id: string | null
          id: string
          joined_at: string
          left_at: string | null
          registration: string
          seat: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          claim_key?: string | null
          display_name: string
          event_id: string
          group_id?: string | null
          id?: string
          joined_at?: string
          left_at?: string | null
          registration?: string
          seat: number
          user_id?: string | null
        }
        Update: {
          claim_key?: string | null
          display_name?: string
          event_id?: string
          group_id?: string | null
          id?: string
          joined_at?: string
          left_at?: string | null
          registration?: string
          seat?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "members_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "members_event_id_group_id_fkey"
            columns: ["event_id", "group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["event_id", "id"]
          },
        ]
      }
      payments: {
        Row: {
          event_id: string
          expense_id: string
          member_id: string
          round_id: string
          yen: number
        }
        ComputedFields: never
        Insert: {
          event_id: string
          expense_id: string
          member_id: string
          round_id: string
          yen: number
        }
        Update: {
          event_id?: string
          expense_id?: string
          member_id?: string
          round_id?: string
          yen?: number
        }
        Relationships: [
          {
            foreignKeyName: "payments_event_id_round_id_expense_id_fkey"
            columns: ["event_id", "round_id", "expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["event_id", "round_id", "id"]
          },
          {
            foreignKeyName: "payments_event_id_round_id_member_id_fkey"
            columns: ["event_id", "round_id", "member_id"]
            isOneToOne: false
            referencedRelation: "round_members"
            referencedColumns: ["event_id", "round_id", "member_id"]
          },
        ]
      }
      round_members: {
        Row: {
          event_id: string
          member_id: string
          round_id: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          member_id: string
          round_id: string
        }
        Update: {
          event_id?: string
          member_id?: string
          round_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "round_members_event_id_member_id_fkey"
            columns: ["event_id", "member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["event_id", "id"]
          },
          {
            foreignKeyName: "round_members_event_id_round_id_fkey"
            columns: ["event_id", "round_id"]
            isOneToOne: false
            referencedRelation: "rounds"
            referencedColumns: ["event_id", "id"]
          },
        ]
      }
      rounds: {
        Row: {
          event_id: string
          id: string
          name: string
          position: number
        }
        ComputedFields: never
        Insert: {
          event_id: string
          id?: string
          name: string
          position: number
        }
        Update: {
          event_id?: string
          id?: string
          name?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "rounds_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_pending_members: {
        Args: { p_event: string; p_names: string[]; p_version: number }
        Returns: undefined
      }
      add_round: {
        Args: {
          p_event: string
          p_members: string[]
          p_name: string
          p_version: number
        }
        Returns: string
      }
      add_round_with_expense: {
        Args: {
          p_bill: Json
          p_event: string
          p_members: string[]
          p_name: string
          p_version: number
        }
        Returns: string
      }
      change_invite: {
        Args: { p_event: string; p_pause: boolean; p_version: number }
        Returns: undefined
      }
      claim_member: {
        Args: { p_code: string; p_key: string }
        Returns: string
      }
      create_event: {
        Args: { p_id: string; p_name: string; p_title: string }
        Returns: string
      }
      invite_info: {
        Args: { p_code: string }
        Returns: {
          closed: boolean
          full_event: boolean
          joined_id: string
          title: string
        }[]
      }
      invite_options: {
        Args: { p_code: string }
        Returns: {
          choices: Json
          closed: boolean
          full_event: boolean
          joined_id: string
          paused: boolean
          title: string
        }[]
      }
      invite_status: {
        Args: { p_code: string }
        Returns: {
          closed: boolean
          full_event: boolean
          joined_id: string
          paused: boolean
          title: string
        }[]
      }
      issue_recovery_code: {
        Args: { p_event: string; p_generation: number }
        Returns: string
      }
      join_event: { Args: { p_code: string; p_name: string }; Returns: string }
      my_event_summaries: {
        Args: { p_before_created?: string; p_before_id?: string }
        Returns: {
          activity_at: string
          bill_count: number
          closed: boolean
          created_at: string
          id: string
          member_count: number
          my_net_yen: number
          title: string
          total_yen: number
        }[]
      }
      my_member_id: { Args: { p_event: string }; Returns: string }
      my_recovery_generation: { Args: { p_event: string }; Returns: number }
      recover_member: {
        Args: { p_invite: string; p_secret: string }
        Returns: {
          event_id: string
          limited: boolean
          replacement_code: string
        }[]
      }
      release_member: {
        Args: { p_event: string; p_member: string; p_version: number }
        Returns: undefined
      }
      save_expense: {
        Args: {
          p_bill: Json
          p_edit: boolean
          p_event: string
          p_version: number
        }
        Returns: string
      }
      set_event_closed: {
        Args: { p_closed: boolean; p_event: string; p_version: number }
        Returns: undefined
      }
      set_groups: {
        Args: { p_event: string; p_groups: Json; p_version: number }
        Returns: undefined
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

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
