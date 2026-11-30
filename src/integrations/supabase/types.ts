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
      georef_cache: {
        Row: {
          country_key: string
          created_at: string
          locality_key: string
          response: Json
        }
        Insert: {
          country_key?: string
          created_at?: string
          locality_key: string
          response: Json
        }
        Update: {
          country_key?: string
          created_at?: string
          locality_key?: string
          response?: Json
        }
        Relationships: []
      }
      georef_limits: {
        Row: {
          ip_hash: string
          requests: number
          window_start: string
        }
        Insert: {
          ip_hash: string
          requests?: number
          window_start: string
        }
        Update: {
          ip_hash?: string
          requests?: number
          window_start?: string
        }
        Relationships: []
      }
      georef_requests: {
        Row: {
          id: number
          ip_hash: string
          query: Json
          requested_at: string
          status: string
        }
        Insert: {
          id?: never
          ip_hash: string
          query: Json
          requested_at?: string
          status: string
        }
        Update: {
          id?: never
          ip_hash?: string
          query?: Json
          requested_at?: string
          status?: string
        }
        Relationships: []
      }
      georef_service: {
        Row: {
          credit_day: string | null
          credit_hour: string | null
          day_calls: number
          geonames_username: string | null
          hour_calls: number
          id: boolean
          interval_ms: number
          lease_token: string | null
          lease_until: string | null
          next_allowed: string
          search_url: string | null
          web_search_url: string
        }
        Insert: {
          credit_day?: string | null
          credit_hour?: string | null
          day_calls?: number
          geonames_username?: string | null
          hour_calls?: number
          id?: boolean
          interval_ms?: number
          lease_token?: string | null
          lease_until?: string | null
          next_allowed?: string
          search_url?: string | null
          web_search_url?: string
        }
        Update: {
          credit_day?: string | null
          credit_hour?: string | null
          day_calls?: number
          geonames_username?: string | null
          hour_calls?: number
          id?: boolean
          interval_ms?: number
          lease_token?: string | null
          lease_until?: string | null
          next_allowed?: string
          search_url?: string | null
          web_search_url?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      geonames_outgoing: {
        Args: { p_count_ip: boolean; p_ip_hash: string; p_token: string }
        Returns: Json
      }
      georef_acquire: {
        Args: { p_country: string; p_locality: string; p_token: string }
        Returns: Json
      }
      georef_release: {
        Args: {
          p_country: string
          p_locality: string
          p_response?: Json
          p_retry?: number
          p_token: string
        }
        Returns: undefined
      }
      georef_take_limit: { Args: { p_ip_hash: string }; Returns: Json }
      georef_upstream_slot: { Args: { p_token: string }; Returns: number }
      web_gazetteer_acquire: {
        Args: { p_country: string; p_locality: string; p_token: string }
        Returns: Json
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
