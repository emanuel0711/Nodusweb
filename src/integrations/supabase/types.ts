export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.15";
  };
  public: {
    Tables: {
      catalog_imports: {
        Row: {
          id: string;
          user_id: string;
          file_name: string;
          category: string;
          inserted_count: number;
          updated_count: number;
          ignored_count: number;
          error_count: number;
          snapshot: Json;
          stock_updated_at: string | null;
          stock_covered_count: number;
          product_count: number;
          undone_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          file_name: string;
          category: string;
          inserted_count?: number;
          updated_count?: number;
          ignored_count?: number;
          error_count?: number;
          snapshot?: Json;
          stock_updated_at?: string | null;
          stock_covered_count?: number;
          product_count?: number;
          undone_at?: string | null;
          created_at?: string;
        };
        Update: {
          stock_updated_at?: string | null;
          stock_covered_count?: number;
          product_count?: number;
          undone_at?: string | null;
        };
        Relationships: [];
      };
      club_carousels: {
        Row: {
          id: string;
          user_id: string;
          code: string;
          name: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          code: string;
          name: string;
          created_at?: string;
        };
        Update: { code?: string; name?: string };
        Relationships: [];
      };
      offer_drafts: {
        Row: {
          user_id: string;
          payload: Json;
          revision: number;
          updated_at: string;
        };
        Insert: {
          user_id?: string;
          payload: Json;
          revision?: number;
          updated_at?: string;
        };
        Update: { payload?: Json; revision?: number };
        Relationships: [];
      };
      offer_memories: {
        Row: {
          user_id: string;
          kind: "imagem" | "revisao" | "custo";
          offer_key: string;
          value: Json;
          last_used_on: string;
          updated_at: string;
        };
        Insert: {
          user_id?: string;
          kind: "imagem" | "revisao" | "custo";
          offer_key: string;
          value: Json;
          last_used_on?: string;
          updated_at?: string;
        };
        Update: { value?: Json; last_used_on?: string };
        Relationships: [];
      };
      offer_match_memory: {
        Row: {
          id: string;
          user_id: string;
          offer_key: string;
          codes: string[];
          candidate_codes: string[];
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          offer_key: string;
          codes?: string[];
          candidate_codes?: string[];
          updated_at?: string;
        };
        Update: { codes?: string[]; candidate_codes?: string[]; updated_at?: string };
        Relationships: [];
      };
      image_candidates: {
        Row: {
          background_score: number | null;
          created_at: string;
          height: number | null;
          id: string;
          product_id: string;
          reviewed_at: string | null;
          score: number;
          score_details: Json;
          source: string;
          status: string;
          title: string | null;
          url: string;
          user_id: string;
          width: number | null;
        };
        Insert: {
          background_score?: number | null;
          created_at?: string;
          height?: number | null;
          id?: string;
          product_id: string;
          reviewed_at?: string | null;
          score?: number;
          score_details?: Json;
          source: string;
          status?: string;
          title?: string | null;
          url: string;
          user_id: string;
          width?: number | null;
        };
        Update: {
          background_score?: number | null;
          created_at?: string;
          height?: number | null;
          id?: string;
          product_id?: string;
          reviewed_at?: string | null;
          score?: number;
          score_details?: Json;
          source?: string;
          status?: string;
          title?: string | null;
          url?: string;
          user_id?: string;
          width?: number | null;
        };
        Relationships: [];
      };
      offer_runs: {
        Row: {
          created_at: string;
          file_name: string;
          id: string;
          matched_items: number;
          total_items: number;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          file_name: string;
          id?: string;
          matched_items?: number;
          total_items?: number;
          user_id: string;
        };
        Update: {
          created_at?: string;
          file_name?: string;
          id?: string;
          matched_items?: number;
          total_items?: number;
          user_id?: string;
        };
        Relationships: [];
      };
      products: {
        Row: {
          category: string | null;
          cost: number | null;
          created_at: string;
          description: string;
          ean: string | null;
          additional_eans: string[];
          id: string;
          image_last_checked_at: string | null;
          image_search_version: number;
          image_status: string;
          image_url: string | null;
          internal_code: string | null;
          promotion_code: string | null;
          stock_quantity: number | null;
          stock_updated_at: string | null;
          unit: string | null;
          unit_price: number | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          category?: string | null;
          cost?: number | null;
          created_at?: string;
          description: string;
          ean?: string | null;
          additional_eans?: string[];
          id?: string;
          image_last_checked_at?: string | null;
          image_search_version?: number;
          image_status?: string;
          image_url?: string | null;
          internal_code?: string | null;
          promotion_code?: string | null;
          stock_quantity?: number | null;
          stock_updated_at?: string | null;
          unit?: string | null;
          unit_price?: number | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          category?: string | null;
          cost?: number | null;
          created_at?: string;
          description?: string;
          ean?: string | null;
          additional_eans?: string[];
          id?: string;
          image_last_checked_at?: string | null;
          image_search_version?: number;
          image_status?: string;
          image_url?: string | null;
          internal_code?: string | null;
          promotion_code?: string | null;
          stock_quantity?: number | null;
          stock_updated_at?: string | null;
          unit?: string | null;
          unit_price?: number | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      catalog_product_match_key: {
        Args: {
          p_description: string | null;
          p_ean: string | null;
          p_internal_code: string | null;
          p_promotion_code: string | null;
        };
        Returns: string;
      };
      conflitos_catalogo: {
        Args: never;
        Returns: Database["public"]["Tables"]["products"]["Row"][];
      };
      resumo_categorias_catalogo: {
        Args: never;
        Returns: { categoria: string | null; total: number; assinatura: string }[];
      };
      nodus_usuario_autorizado: { Args: never; Returns: boolean };
      import_catalog: {
        Args: {
          p_category: string;
          p_error_count?: number;
          p_file_name: string;
          p_ignored_count?: number;
          p_products: Json;
        };
        Returns: Json;
      };
      marcar_uso_memorias_ofertas: { Args: { p_chaves: string[] }; Returns: number };
      podar_memorias_ofertas: { Args: { p_dias?: number; p_limite?: number }; Returns: number };
      save_offer_match_memory: {
        Args: {
          p_candidate_codes: string[];
          p_codes: string[];
          p_offer_key: string;
          p_updated_at: string | null;
        };
        Returns: string | null;
      };
      undo_catalog_import: { Args: { p_import_id: string }; Returns: undefined };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;
type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends { Insert: infer I }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends { Update: infer U }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
