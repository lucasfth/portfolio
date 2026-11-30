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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      game_scores: {
        Row: {
          created_at: number
          date: string
          display_nickname: string
          elapsed_ms: number
          level: number
          normalized_nickname: string
        }
        Insert: {
          created_at?: number
          date: string
          display_nickname: string
          elapsed_ms: number
          level: number
          normalized_nickname: string
        }
        Update: {
          created_at?: number
          date?: string
          display_nickname?: string
          elapsed_ms?: number
          level?: number
          normalized_nickname?: string
        }
        Relationships: []
      }
      game_used_runs: {
        Row: {
          run_id: string
          settlement_receipt: Json | null
          used_at: number
        }
        Insert: {
          run_id: string
          used_at?: number
        }
        Update: {
          run_id?: string
          used_at?: number
        }
        Relationships: []
      }
      visits: {
        Row: {
          created_at: string
          id: number
          path: string
          referrer_domain: string | null
          region: string | null
          visit_hash: string | null
          visitor_kind: string
        }
        Insert: {
          created_at?: string
          id?: never
          path: string
          referrer_domain?: string | null
          region?: string | null
          visit_hash?: string | null
          visitor_kind?: string
        }
        Update: {
          created_at?: string
          id?: never
          path?: string
          referrer_domain?: string | null
          region?: string | null
          visit_hash?: string | null
          visitor_kind?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_game_run: { Args: { p_run_id: string }; Returns: boolean }
      claim_paid_game_run: { Args: { p_run_id: string; p_score: Json; p_network: string }; Returns: boolean }
      claim_game_payment: { Args: { p_run_id: string; p_score: Json; p_payment_ref: Json }; Returns: boolean }
      record_game_payment: { Args: { p_run_id: string; p_receipt: Json }; Returns: boolean }
      claim_and_save_free_game_score: Database["public"]["Functions"]["save_game_best_score"]
      finish_paid_game_run: { Args: { p_run_id: string; p_state: string; p_transaction: string | null; p_network?: string }; Returns: boolean }
      release_rejected_game_run: { Args: { p_run_id: string }; Returns: boolean }
      record_game_settlement: { Args: { p_run_id: string; p_receipt: Json }; Returns: boolean }
      record_visit:
        | {
            Args: {
              p_path: string
              p_referrer_domain: string
              p_region: string
              p_visitor_kind: string
            }
            Returns: undefined
          }
        | {
            Args: {
              p_path: string
              p_referrer_domain: string
              p_region: string
              p_visit_hash: string
              p_visitor_kind: string
            }
            Returns: undefined
          }
      save_game_best_score: {
        Args: {
          p_date: string
          p_display_nickname: string
          p_elapsed_ms: number
          p_level: number
          p_normalized_nickname: string
          p_run_id: string
        }
        Returns: {
          created_at: number
          date: string
          display_nickname: string
          elapsed_ms: number
          level: number
          normalized_nickname: string
        }
        SetofOptions: {
          from: "*"
          to: "game_scores"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      stats_overview: { Args: never; Returns: Json }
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
