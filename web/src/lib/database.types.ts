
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
            "admins": {
                  Row: {
                    "added_at": string,"email": string,"note": string | null
                  }
                  Insert: {
                    "added_at"?: string,"email": string,"note"?: string | null
                  }
                  Update: {
                    "added_at"?: string,"email"?: string,"note"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor": string | null,"actor_email": string | null,"at": string,"detail": NonNullable<Json>,"id": number,"reason": string
                  }
                  Insert: {
                    "action": string,"actor"?: string | null,"actor_email"?: string | null,"at"?: string,"detail"?: NonNullable<Json>,"id"?: never,"reason"?: string
                  }
                  Update: {
                    "action"?: string,"actor"?: string | null,"actor_email"?: string | null,"at"?: string,"detail"?: NonNullable<Json>,"id"?: never,"reason"?: string
                  }
                  Relationships: [
                    
                  ]
                },"bracket_nodes": {
                  Row: {
                    "draw_id": string,"entry_a": string | null,"entry_b": string | null,"id": string,"idx": number,"label": string,"match_id": string | null,"round": number,"source_a": string | null,"source_b": string | null,"winner_entry": string | null
                  }
                  Insert: {
                    "draw_id": string,"entry_a"?: string | null,"entry_b"?: string | null,"id"?: string,"idx": number,"label": string,"match_id"?: string | null,"round": number,"source_a"?: string | null,"source_b"?: string | null,"winner_entry"?: string | null
                  }
                  Update: {
                    "draw_id"?: string,"entry_a"?: string | null,"entry_b"?: string | null,"id"?: string,"idx"?: number,"label"?: string,"match_id"?: string | null,"round"?: number,"source_a"?: string | null,"source_b"?: string | null,"winner_entry"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "bracket_nodes_draw_id_fkey"
      columns: ["draw_id"]
isOneToOne: false
      referencedRelation: "draws"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bracket_nodes_entry_a_fkey"
      columns: ["entry_a"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bracket_nodes_entry_b_fkey"
      columns: ["entry_b"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bracket_nodes_match_fk"
      columns: ["match_id"]
isOneToOne: false
      referencedRelation: "matches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bracket_nodes_match_fk"
      columns: ["match_id"]
isOneToOne: false
      referencedRelation: "rating_matches_v"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bracket_nodes_winner_entry_fkey"
      columns: ["winner_entry"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id"]
    }
                  ]
                },"draw_entries": {
                  Row: {
                    "draw_id": string,"entry_id": string,"group_label": string | null,"pair_rating": number,"provisional": boolean,"seed": number
                  }
                  Insert: {
                    "draw_id": string,"entry_id": string,"group_label"?: string | null,"pair_rating": number,"provisional"?: boolean,"seed": number
                  }
                  Update: {
                    "draw_id"?: string,"entry_id"?: string,"group_label"?: string | null,"pair_rating"?: number,"provisional"?: boolean,"seed"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "draw_entries_draw_id_fkey"
      columns: ["draw_id"]
isOneToOne: false
      referencedRelation: "draws"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "draw_entries_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id"]
    }
                  ]
                },"draws": {
                  Row: {
                    "category_id": string,"created_at": string,"created_by": string | null,"format": string,"group_size": number,"health": NonNullable<Json>,"id": string,"published_at": string | null,"published_by": string | null,"qualifiers": number,"seeding": string,"status": string,"tournament_id": string
                  }
                  Insert: {
                    "category_id": string,"created_at"?: string,"created_by"?: string | null,"format": string,"group_size"?: number,"health"?: NonNullable<Json>,"id"?: string,"published_at"?: string | null,"published_by"?: string | null,"qualifiers"?: number,"seeding"?: string,"status"?: string,"tournament_id": string
                  }
                  Update: {
                    "category_id"?: string,"created_at"?: string,"created_by"?: string | null,"format"?: string,"group_size"?: number,"health"?: NonNullable<Json>,"id"?: string,"published_at"?: string | null,"published_by"?: string | null,"qualifiers"?: number,"seeding"?: string,"status"?: string,"tournament_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "draws_category_id_fkey"
      columns: ["category_id"]
isOneToOne: true
      referencedRelation: "tournament_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "draws_tournament_id_fkey"
      columns: ["tournament_id"]
isOneToOne: false
      referencedRelation: "tournaments"
      referencedColumns: ["id"]
    }
                  ]
                },"email_outbox": {
                  Row: {
                    "attempts": number,"created_at": string,"data": NonNullable<Json>,"id": number,"last_error": string | null,"sent_at": string | null,"status": string,"template": string,"to_email": string
                  }
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: never,"last_error"?: string | null,"sent_at"?: string | null,"status"?: string,"template": string,"to_email": string
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: never,"last_error"?: string | null,"sent_at"?: string | null,"status"?: string,"template"?: string,"to_email"?: string
                  }
                  Relationships: [
                    
                  ]
                },"entries": {
                  Row: {
                    "category_id": string,"closed_at": string | null,"confirmed_at": string | null,"created_at": string,"created_by": string,"id": string,"seed": number | null,"status": Database["public"]['Enums']["entry_status"],"tournament_id": string
                  }
                  Insert: {
                    "category_id": string,"closed_at"?: string | null,"confirmed_at"?: string | null,"created_at"?: string,"created_by": string,"id"?: string,"seed"?: number | null,"status": Database["public"]['Enums']["entry_status"],"tournament_id": string
                  }
                  Update: {
                    "category_id"?: string,"closed_at"?: string | null,"confirmed_at"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"seed"?: number | null,"status"?: Database["public"]['Enums']["entry_status"],"tournament_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "entries_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "tournament_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entries_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entries_tournament_id_fkey"
      columns: ["tournament_id"]
isOneToOne: false
      referencedRelation: "tournaments"
      referencedColumns: ["id"]
    }
                  ]
                },"entry_players": {
                  Row: {
                    "active": boolean,"division": Database["public"]['Enums']["division"],"entry_id": string,"level_at_entry": Database["public"]['Enums']["level"] | null,"player_id": string,"tournament_id": string
                  }
                  Insert: {
                    "active"?: boolean,"division": Database["public"]['Enums']["division"],"entry_id": string,"level_at_entry"?: Database["public"]['Enums']["level"] | null,"player_id": string,"tournament_id": string
                  }
                  Update: {
                    "active"?: boolean,"division"?: Database["public"]['Enums']["division"],"entry_id"?: string,"level_at_entry"?: Database["public"]['Enums']["level"] | null,"player_id"?: string,"tournament_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "entry_players_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entry_players_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entry_players_tournament_id_fkey"
      columns: ["tournament_id"]
isOneToOne: false
      referencedRelation: "tournaments"
      referencedColumns: ["id"]
    }
                  ]
                },"host_grants": {
                  Row: {
                    "email": string,"granted_at": string,"granted_by": string | null,"revoked_at": string | null,"revoked_by": string | null
                  }
                  Insert: {
                    "email": string,"granted_at"?: string,"granted_by"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null
                  }
                  Update: {
                    "email"?: string,"granted_at"?: string,"granted_by"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"matches": {
                  Row: {
                    "a1": string,"a1_side": string | null,"a2": string,"a2_side": string | null,"b1": string,"b1_side": string | null,"b2": string,"b2_side": string | null,"bracket_node": string | null,"category_id": string,"court": string,"created_at": string,"draw_id": string | null,"draw_round": number | null,"entry_a": string | null,"entry_b": string | null,"finished_at": string | null,"games_a": number,"games_b": number,"group_label": string | null,"id": string,"live_state": NonNullable<Json>,"played_on": string,"result": string,"result_note": string | null,"round_label": string,"scheduled_at": string | null,"score_updated_at": string | null,"score_updated_by": string | null,"sets": NonNullable<Json>,"stage": Database["public"]['Enums']["match_stage"],"started_at": string | null,"status": Database["public"]['Enums']["match_status"],"tournament_id": string,"updated_at": string,"version": number,"video_url": string | null,"void_reason": string | null,"winner": string | null,"match_state": Json | null
                  }
                  Insert: {
                    "a1": string,"a1_side"?: string | null,"a2": string,"a2_side"?: string | null,"b1": string,"b1_side"?: string | null,"b2": string,"b2_side"?: string | null,"bracket_node"?: string | null,"category_id": string,"court"?: string,"created_at"?: string,"draw_id"?: string | null,"draw_round"?: number | null,"entry_a"?: string | null,"entry_b"?: string | null,"finished_at"?: string | null,"games_a"?: number,"games_b"?: number,"group_label"?: string | null,"id"?: string,"live_state"?: NonNullable<Json>,"played_on": string,"result"?: string,"result_note"?: string | null,"round_label"?: string,"scheduled_at"?: string | null,"score_updated_at"?: string | null,"score_updated_by"?: string | null,"sets"?: NonNullable<Json>,"stage"?: Database["public"]['Enums']["match_stage"],"started_at"?: string | null,"status"?: Database["public"]['Enums']["match_status"],"tournament_id": string,"updated_at"?: string,"version"?: number,"video_url"?: string | null,"void_reason"?: string | null,"winner"?: string | null
                  }
                  Update: {
                    "a1"?: string,"a1_side"?: string | null,"a2"?: string,"a2_side"?: string | null,"b1"?: string,"b1_side"?: string | null,"b2"?: string,"b2_side"?: string | null,"bracket_node"?: string | null,"category_id"?: string,"court"?: string,"created_at"?: string,"draw_id"?: string | null,"draw_round"?: number | null,"entry_a"?: string | null,"entry_b"?: string | null,"finished_at"?: string | null,"games_a"?: number,"games_b"?: number,"group_label"?: string | null,"id"?: string,"live_state"?: NonNullable<Json>,"played_on"?: string,"result"?: string,"result_note"?: string | null,"round_label"?: string,"scheduled_at"?: string | null,"score_updated_at"?: string | null,"score_updated_by"?: string | null,"sets"?: NonNullable<Json>,"stage"?: Database["public"]['Enums']["match_stage"],"started_at"?: string | null,"status"?: Database["public"]['Enums']["match_status"],"tournament_id"?: string,"updated_at"?: string,"version"?: number,"video_url"?: string | null,"void_reason"?: string | null,"winner"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "matches_a1_fkey"
      columns: ["a1"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_a2_fkey"
      columns: ["a2"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_b1_fkey"
      columns: ["b1"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_b2_fkey"
      columns: ["b2"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_bracket_node_fkey"
      columns: ["bracket_node"]
isOneToOne: false
      referencedRelation: "bracket_nodes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "tournament_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_draw_id_fkey"
      columns: ["draw_id"]
isOneToOne: false
      referencedRelation: "draws"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_entry_a_fkey"
      columns: ["entry_a"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_entry_b_fkey"
      columns: ["entry_b"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_tournament_id_fkey"
      columns: ["tournament_id"]
isOneToOne: false
      referencedRelation: "tournaments"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_requests": {
                  Row: {
                    "category_id": string,"created_at": string,"entry_id": string,"expires_at": string,"from_player": string,"id": string,"responded_at": string | null,"status": Database["public"]['Enums']["request_status"],"to_player": string,"tournament_id": string
                  }
                  Insert: {
                    "category_id": string,"created_at"?: string,"entry_id": string,"expires_at"?: string,"from_player": string,"id"?: string,"responded_at"?: string | null,"status"?: Database["public"]['Enums']["request_status"],"to_player": string,"tournament_id": string
                  }
                  Update: {
                    "category_id"?: string,"created_at"?: string,"entry_id"?: string,"expires_at"?: string,"from_player"?: string,"id"?: string,"responded_at"?: string | null,"status"?: Database["public"]['Enums']["request_status"],"to_player"?: string,"tournament_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_requests_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "tournament_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_requests_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_requests_from_player_fkey"
      columns: ["from_player"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_requests_to_player_fkey"
      columns: ["to_player"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_requests_tournament_id_fkey"
      columns: ["tournament_id"]
isOneToOne: false
      referencedRelation: "tournaments"
      referencedColumns: ["id"]
    }
                  ]
                },"player_contacts": {
                  Row: {
                    "email": string | null,"phone": string | null,"player_id": string,"updated_at": string
                  }
                  Insert: {
                    "email"?: string | null,"phone"?: string | null,"player_id": string,"updated_at"?: string
                  }
                  Update: {
                    "email"?: string | null,"phone"?: string | null,"player_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "player_contacts_player_id_fkey"
      columns: ["player_id"]
isOneToOne: true
      referencedRelation: "players"
      referencedColumns: ["id"]
    }
                  ]
                },"player_level_floors": {
                  Row: {
                    "division": Database["public"]['Enums']["division"],"floor": Database["public"]['Enums']["level"],"player_id": string,"reason": string,"set_at": string,"set_by": string | null
                  }
                  Insert: {
                    "division": Database["public"]['Enums']["division"],"floor": Database["public"]['Enums']["level"],"player_id": string,"reason": string,"set_at"?: string,"set_by"?: string | null
                  }
                  Update: {
                    "division"?: Database["public"]['Enums']["division"],"floor"?: Database["public"]['Enums']["level"],"player_id"?: string,"reason"?: string,"set_at"?: string,"set_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "player_level_floors_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    }
                  ]
                },"player_levels": {
                  Row: {
                    "division": Database["public"]['Enums']["division"],"floor": Database["public"]['Enums']["level"] | null,"level": Database["public"]['Enums']["level"] | null,"player_id": string,"rating_level": Database["public"]['Enums']["level"] | null,"updated_at": string
                  }
                  Insert: {
                    "division": Database["public"]['Enums']["division"],"floor"?: Database["public"]['Enums']["level"] | null,"level"?: Database["public"]['Enums']["level"] | null,"player_id": string,"rating_level"?: Database["public"]['Enums']["level"] | null,"updated_at"?: string
                  }
                  Update: {
                    "division"?: Database["public"]['Enums']["division"],"floor"?: Database["public"]['Enums']["level"] | null,"level"?: Database["public"]['Enums']["level"] | null,"player_id"?: string,"rating_level"?: Database["public"]['Enums']["level"] | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "player_levels_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    }
                  ]
                },"player_ratings": {
                  Row: {
                    "entry_category": string,"main_partner": string | null,"n_matches": number,"n_partners": number,"partner_corr": number | null,"player_id": string,"rating": number,"run_id": number,"sd": number,"seedable": boolean
                  }
                  Insert: {
                    "entry_category": string,"main_partner"?: string | null,"n_matches": number,"n_partners": number,"partner_corr"?: number | null,"player_id": string,"rating": number,"run_id": number,"sd": number,"seedable": boolean
                  }
                  Update: {
                    "entry_category"?: string,"main_partner"?: string | null,"n_matches"?: number,"n_partners"?: number,"partner_corr"?: number | null,"player_id"?: string,"rating"?: number,"run_id"?: number,"sd"?: number,"seedable"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "player_ratings_main_partner_fkey"
      columns: ["main_partner"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "player_ratings_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "player_ratings_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "rating_runs"
      referencedColumns: ["id"]
    }
                  ]
                },"players": {
                  Row: {
                    "aliases": (string)[],"avatar_url": string | null,"city": string,"created_at": string,"full_name": string,"gender": Database["public"]['Enums']["gender"],"id": string,"merged_into": string | null,"removed_at": string | null,"updated_at": string,"user_id": string | null
                  }
                  Insert: {
                    "aliases"?: (string)[],"avatar_url"?: string | null,"city"?: string,"created_at"?: string,"full_name": string,"gender": Database["public"]['Enums']["gender"],"id"?: string,"merged_into"?: string | null,"removed_at"?: string | null,"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "aliases"?: (string)[],"avatar_url"?: string | null,"city"?: string,"created_at"?: string,"full_name"?: string,"gender"?: Database["public"]['Enums']["gender"],"id"?: string,"merged_into"?: string | null,"removed_at"?: string | null,"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "players_merged_into_fkey"
      columns: ["merged_into"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    }
                  ]
                },"rating_config": {
                  Row: {
                    "division": Database["public"]['Enums']["division"],"hysteresis": number,"medium_min": number,"pro_min": number,"updated_at": string,"updated_by": string | null
                  }
                  Insert: {
                    "division": Database["public"]['Enums']["division"],"hysteresis"?: number,"medium_min": number,"pro_min": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "division"?: Database["public"]['Enums']["division"],"hysteresis"?: number,"medium_min"?: number,"pro_min"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"rating_history": {
                  Row: {
                    "day": string,"player_id": string,"rating": number,"run_id": number
                  }
                  Insert: {
                    "day": string,"player_id": string,"rating": number,"run_id": number
                  }
                  Update: {
                    "day"?: string,"player_id"?: string,"rating"?: number,"run_id"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "rating_history_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rating_history_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "rating_runs"
      referencedColumns: ["id"]
    }
                  ]
                },"rating_runs": {
                  Row: {
                    "components": number | null,"engine_version": string | null,"error": string | null,"failures": number,"finished_at": string | null,"gamma": number,"heartbeat_at": string | null,"id": number,"lease_until": string | null,"match_signature": string | null,"n_matches": number | null,"n_players": number | null,"optimiser": Json | null,"phase": string,"published": boolean,"queued_at": string,"reason": string,"requested_by": string | null,"started_at": string | null,"status": Database["public"]['Enums']["run_status"],"steps": number,"tau": number
                  }
                  Insert: {
                    "components"?: number | null,"engine_version"?: string | null,"error"?: string | null,"failures"?: number,"finished_at"?: string | null,"gamma"?: number,"heartbeat_at"?: string | null,"id"?: never,"lease_until"?: string | null,"match_signature"?: string | null,"n_matches"?: number | null,"n_players"?: number | null,"optimiser"?: Json | null,"phase"?: string,"published"?: boolean,"queued_at"?: string,"reason"?: string,"requested_by"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["run_status"],"steps"?: number,"tau"?: number
                  }
                  Update: {
                    "components"?: number | null,"engine_version"?: string | null,"error"?: string | null,"failures"?: number,"finished_at"?: string | null,"gamma"?: number,"heartbeat_at"?: string | null,"id"?: never,"lease_until"?: string | null,"match_signature"?: string | null,"n_matches"?: number | null,"n_players"?: number | null,"optimiser"?: Json | null,"phase"?: string,"published"?: boolean,"queued_at"?: string,"reason"?: string,"requested_by"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["run_status"],"steps"?: number,"tau"?: number
                  }
                  Relationships: [
                    
                  ]
                },"sandbag_flags": {
                  Row: {
                    "belongs_at": string,"entered": string,"excess": number,"note": string | null,"player_id": string,"rating": number,"reviewed_at": string | null,"reviewed_by": string | null,"run_id": number
                  }
                  Insert: {
                    "belongs_at": string,"entered": string,"excess": number,"note"?: string | null,"player_id": string,"rating": number,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"run_id": number
                  }
                  Update: {
                    "belongs_at"?: string,"entered"?: string,"excess"?: number,"note"?: string | null,"player_id"?: string,"rating"?: number,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"run_id"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sandbag_flags_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sandbag_flags_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "rating_runs"
      referencedColumns: ["id"]
    }
                  ]
                },"score_events": {
                  Row: {
                    "actor": string | null,"actor_email": string | null,"after_version": number,"at": string,"before": NonNullable<Json>,"client_id": string,"device_id": string | null,"id": number,"kind": string,"match_id": string,"payload": NonNullable<Json>,"undone": boolean
                  }
                  Insert: {
                    "actor"?: string | null,"actor_email"?: string | null,"after_version": number,"at"?: string,"before": NonNullable<Json>,"client_id": string,"device_id"?: string | null,"id"?: never,"kind": string,"match_id": string,"payload"?: NonNullable<Json>,"undone"?: boolean
                  }
                  Update: {
                    "actor"?: string | null,"actor_email"?: string | null,"after_version"?: number,"at"?: string,"before"?: NonNullable<Json>,"client_id"?: string,"device_id"?: string | null,"id"?: never,"kind"?: string,"match_id"?: string,"payload"?: NonNullable<Json>,"undone"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "score_events_match_id_fkey"
      columns: ["match_id"]
isOneToOne: false
      referencedRelation: "matches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "score_events_match_id_fkey"
      columns: ["match_id"]
isOneToOne: false
      referencedRelation: "rating_matches_v"
      referencedColumns: ["id"]
    }
                  ]
                },"tournament_categories": {
                  Row: {
                    "division": Database["public"]['Enums']["division"],"entry_fee": number,"final_scoring": string | null,"format": string,"id": string,"knockout_scoring": string | null,"level": Database["public"]['Enums']["level"],"max_teams": number,"scoring": string,"tournament_id": string
                  }
                  Insert: {
                    "division": Database["public"]['Enums']["division"],"entry_fee"?: number,"format"?: string,"id"?: string,"level": Database["public"]['Enums']["level"],"max_teams": number,"scoring"?: string,"tournament_id": string
                  }
                  Update: {
                    "division"?: Database["public"]['Enums']["division"],"entry_fee"?: number,"format"?: string,"id"?: string,"level"?: Database["public"]['Enums']["level"],"max_teams"?: number,"scoring"?: string,"tournament_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tournament_categories_tournament_id_fkey"
      columns: ["tournament_id"]
isOneToOne: false
      referencedRelation: "tournaments"
      referencedColumns: ["id"]
    }
                  ]
                },"tournament_courts": {
                  Row: {
                    "id": string,"name": string,"sort": number,"stream_url": string | null,"tournament_id": string
                  }
                  Insert: {
                    "id"?: string,"name": string,"sort"?: number,"stream_url"?: string | null,"tournament_id": string
                  }
                  Update: {
                    "id"?: string,"name"?: string,"sort"?: number,"stream_url"?: string | null,"tournament_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tournament_courts_tournament_id_fkey"
      columns: ["tournament_id"]
isOneToOne: false
      referencedRelation: "tournaments"
      referencedColumns: ["id"]
    }
                  ]
                },"tournament_scorers": {
                  Row: {
                    "courts": (string)[],"email": string,"granted_at": string,"granted_by": string | null,"match_ids": (string)[],"tournament_id": string
                  }
                  Insert: {
                    "courts"?: (string)[],"email": string,"granted_at"?: string,"granted_by"?: string | null,"match_ids"?: (string)[],"tournament_id": string
                  }
                  Update: {
                    "courts"?: (string)[],"email"?: string,"granted_at"?: string,"granted_by"?: string | null,"match_ids"?: (string)[],"tournament_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tournament_scorers_tournament_id_fkey"
      columns: ["tournament_id"]
isOneToOne: false
      referencedRelation: "tournaments"
      referencedColumns: ["id"]
    }
                  ]
                },"tournaments": {
                  Row: {
                    "cancel_reason": string | null,"city": string,"created_at": string,"description": string,"ends_on": string,"host_user": string,"id": string,"name": string,"poster_url": string | null,"recognised": boolean,"recognised_at": string | null,"registration_closes_at": string | null,"starts_on": string,"status": Database["public"]['Enums']["tournament_status"],"stream_url": string | null,"submitted_at": string | null,"updated_at": string,"venue": string
                  }
                  Insert: {
                    "cancel_reason"?: string | null,"city"?: string,"created_at"?: string,"description"?: string,"ends_on": string,"host_user": string,"id"?: string,"name": string,"poster_url"?: string | null,"recognised"?: boolean,"recognised_at"?: string | null,"registration_closes_at"?: string | null,"starts_on": string,"status"?: Database["public"]['Enums']["tournament_status"],"stream_url"?: string | null,"submitted_at"?: string | null,"updated_at"?: string,"venue"?: string
                  }
                  Update: {
                    "cancel_reason"?: string | null,"city"?: string,"created_at"?: string,"description"?: string,"ends_on"?: string,"host_user"?: string,"id"?: string,"name"?: string,"poster_url"?: string | null,"recognised"?: boolean,"recognised_at"?: string | null,"registration_closes_at"?: string | null,"starts_on"?: string,"status"?: Database["public"]['Enums']["tournament_status"],"stream_url"?: string | null,"submitted_at"?: string | null,"updated_at"?: string,"venue"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "current_ratings": {
                  Row: {
                    "entry_category": string | null,"main_partner": string | null,"n_matches": number | null,"n_partners": number | null,"partner_corr": number | null,"player_id": string | null,"rating": number | null,"run_id": number | null,"sd": number | null,"seedable": boolean | null
                  }
                  Insert: {
                           "entry_category"?: string | null,"main_partner"?: string | null,"n_matches"?: number | null,"n_partners"?: number | null,"partner_corr"?: number | null,"player_id"?: string | null,"rating"?: number | null,"run_id"?: number | null,"sd"?: number | null,"seedable"?: boolean | null
                         }
                        Update: {
                           "entry_category"?: string | null,"main_partner"?: string | null,"n_matches"?: number | null,"n_partners"?: number | null,"partner_corr"?: number | null,"player_id"?: string | null,"rating"?: number | null,"run_id"?: number | null,"sd"?: number | null,"seedable"?: boolean | null
                         }
                        Relationships: [
                    {
      foreignKeyName: "player_ratings_main_partner_fkey"
      columns: ["main_partner"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "player_ratings_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "player_ratings_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "rating_runs"
      referencedColumns: ["id"]
    }
                  ]
                },"current_run_id": {
                  Row: {
                    "run_id": number | null
                  }
                  Relationships: [
                    
                  ]
                },"rating_matches_v": {
                  Row: {
                    "a1": string | null,"a2": string | null,"b1": string | null,"b2": string | null,"category": string | null,"games_a": number | null,"games_b": number | null,"id": string | null,"played_on": string | null,"stage": string | null,"tournament_id": string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "matches_tournament_id_fkey"
      columns: ["tournament_id"]
isOneToOne: false
      referencedRelation: "tournaments"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "admin_duplicate_candidates":
{ Args: { "p_limit"?: number }; Returns: {
              "a": string,"a_name": string,"b": string,"b_name": string,"confidence": number,"why": string
            }[]
                           },
"admin_edit_score":
{ Args: { "p_match": string,"p_reason": string,"p_sets": Json }; Returns: undefined
                           },
"admin_health":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_players":
{ Args: { "p_limit"?: number,"p_query"?: string }; Returns: {
              "city": string,"email": string,"full_name": string,"gender": Database["public"]['Enums']["gender"],"has_account": boolean,"id": string,"merged_into": string,"n_matches": number,"phone": string,"rating": number,"removed_at": string,"sd": number
            }[]
                           },
"admin_update_player":
{ Args: { "p_city": string,"p_full_name": string,"p_gender": Database["public"]['Enums']["gender"],"p_player": string,"p_reason": string }; Returns: undefined
                           },
"allowed_levels":
{ Args: { "p_level": Database["public"]['Enums']["level"] }; Returns: (Database["public"]['Enums']["level"])[]
                           },
"last_score_change":
{ Args: { "p_match": string }; Returns: Json
                           },
"apply_score":
{ Args: { "p_client_id": string,"p_match": string,"p_op": Json }; Returns: Json
                           },
"bracket_retract":
{ Args: { "p_node": string }; Returns: undefined
                           },
"bracket_advance":
{ Args: { "p_node": string,"p_winner": string }; Returns: undefined
                           },
"bracket_kickoff":
{ Args: { "p_draw": string }; Returns: undefined
                           },
"bracket_order":
{ Args: { "p_size": number }; Returns: (number)[]
                           },
"can_score":
{ Args: { "p_match": string }; Returns: boolean
                           },
"can_see_tournament":
{ Args: { "t_id": string }; Returns: boolean
                           },
"cancel_tournament":
{ Args: { "p_reason": string,"p_tournament": string }; Returns: undefined
                           },
"category_full":
{ Args: { "p_category": string }; Returns: boolean
                           },
"claim_emails":
{ Args: { "p_limit"?: number }; Returns: {
              "attempts": number,
"created_at": string,
"data": NonNullable<Json>,
"id": number,
"last_error": string | null,
"sent_at": string | null,
"status": string,
"template": string,
"to_email": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "email_outbox"
        isOneToOne: false
        isSetofReturn: true
      } },
"claim_rating_step":
{ Args: Record<PropertyKey, never>; Returns: {
              "components": number | null,
"engine_version": string | null,
"error": string | null,
"failures": number,
"finished_at": string | null,
"gamma": number,
"heartbeat_at": string | null,
"id": number,
"lease_until": string | null,
"match_signature": string | null,
"n_matches": number | null,
"n_players": number | null,
"optimiser": Json | null,
"phase": string,
"published": boolean,
"queued_at": string,
"reason": string,
"requested_by": string | null,
"started_at": string | null,
"status": Database["public"]['Enums']["run_status"],
"steps": number,
"tau": number
            }[]
                          SetofOptions: {
        from: "*"
        to: "rating_runs"
        isOneToOne: false
        isSetofReturn: true
      } },
"close_entry":
{ Args: { "p_entry": string,"p_status": Database["public"]['Enums']["entry_status"] }; Returns: undefined
                           },
"complete_profile":
{ Args: { "p_city"?: string,"p_full_name": string,"p_gender": Database["public"]['Enums']["gender"],"p_phone": string }; Returns: string
                           },
"create_entry_match":
{ Args: { "p_draw": string,"p_draw_round": number,"p_entry_a": string,"p_entry_b": string,"p_group": string,"p_node": string,"p_round_label": string,"p_stage": Database["public"]['Enums']["match_stage"] }; Returns: string
                           },
"create_match":
{ Args: { "p_category": string,"p_court"?: string,"p_entry_a": string,"p_entry_b": string,"p_round_label"?: string,"p_scheduled_at"?: string,"p_stage"?: Database["public"]['Enums']["match_stage"] }; Returns: string
                           },
"create_tournament":
{ Args: { "p_categories": Json,"p_description": string,"p_ends_on": string,"p_name": string,"p_registration_closes_at": string,"p_starts_on": string,"p_venue": string }; Returns: string
                           },
"current_email":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"current_gamma":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"current_player_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"delete_category":
{ Args: { "p_category": string }; Returns: undefined
                           },
"delete_match":
{ Args: { "p_match": string }; Returns: undefined
                           },
"division_label":
{ Args: { "d": Database["public"]['Enums']["division"] }; Returns: string
                           },
"divisions_for":
{ Args: { "g": Database["public"]['Enums']["gender"] }; Returns: (Database["public"]['Enums']["division"])[]
                           },
"draw_fill_from_groups":
{ Args: { "p_draw": string }; Returns: undefined
                           },
"draw_recompute_health":
{ Args: { "p_draw": string }; Returns: Json
                           },
"eligible_categories":
{ Args: { "p_tournament": string }; Returns: {
              "allowed": boolean,"category_id": string,"division": Database["public"]['Enums']["division"],"level": Database["public"]['Enums']["level"],"max_teams": number,"reason": string,"teams": number
            }[]
                           },
"enqueue_email":
{ Args: { "p_data": Json,"p_player": string,"p_template": string }; Returns: undefined
                           },
"entrant_players":
{ Args: { "p_category"?: string,"p_tournament": string }; Returns: {
              "player_id": string
            }[]
                           },
"entry_strength":
{ Args: { "p_entry": string }; Returns: {
              "pair_rating": number,"provisional": boolean
            }[]
                           },
"expected_share":
{ Args: { "a": number,"b": number }; Returns: number
                           },
"expire_partner_requests":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"finish_email":
{ Args: { "p_error"?: string,"p_id": number,"p_ok": boolean }; Returns: undefined
                           },
"generate_draw":
{ Args: { "p_category": string,"p_format"?: string,"p_group_size"?: number,"p_qualifiers"?: number,"p_seeding"?: string }; Returns: string
                           },
"grant_host":
{ Args: { "p_email": string,"p_reason": string }; Returns: undefined
                           },
"grant_scorer":
{ Args: { "p_courts"?: (string)[],"p_email": string,"p_match_ids"?: (string)[],"p_tournament": string }; Returns: undefined
                           },
"group_standings":
{ Args: { "p_draw": string }; Returns: {
              "entry_id": string,"games_against": number,"games_for": number,"group_label": string,"lost": number,"played": number,"rank": number,"seed": number,"sets_against": number,"sets_for": number,"won": number
            }[]
                           },
"host_add_team":
{ Args: { "p_category": string,"p_player_1": string,"p_player_2": string,"p_reason"?: string }; Returns: string
                           },
"host_create_player":
{ Args: { "p_full_name": string,"p_gender": Database["public"]['Enums']["gender"],"p_phone": string }; Returns: string
                           },
"host_replace_player":
{ Args: { "p_entry": string,"p_in": string,"p_out": string,"p_reason": string }; Returns: undefined
                           },
"host_search_players":
{ Args: { "p_query": string,"p_tournament": string }; Returns: {
              "city": string,"full_name": string,"gender": Database["public"]['Enums']["gender"],"has_account": boolean,"levels": Json,"player_id": string,"rating": number
            }[]
                           },
"host_withdraw_entry":
{ Args: { "p_entry": string,"p_reason": string }; Returns: undefined
                           },
"hosts_tournament":
{ Args: { "t_id": string }; Returns: boolean
                           },
"invoke_function":
{ Args: { "p_body"?: Json,"p_name": string }; Returns: undefined
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_host":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"level_label":
{ Args: { "l": Database["public"]['Enums']["level"] }; Returns: string
                           },
"level_rank":
{ Args: { "l": Database["public"]['Enums']["level"] }; Returns: number
                           },
"match_state":
{ Args: { "m": Database["public"]['Tables']["matches"]['Row'] }; Returns: Json
                           },
"merge_players":
{ Args: { "p_reason": string,"p_source": string,"p_target": string }; Returns: undefined
                           },
"message_entrants":
{ Args: { "p_category": string,"p_message": string,"p_tournament": string }; Returns: number
                           },
"pair_pulse":
{ Args: { "gamma": number,"r1": number,"r2": number }; Returns: number
                           },
"pair_solo_pool":
{ Args: { "p_category": string }; Returns: number
                           },
"player_block_reason":
{ Args: { "p_as_partner"?: boolean,"p_category": string,"p_player": string }; Returns: string
                           },
"player_level":
{ Args: { "p_division": Database["public"]['Enums']["division"],"p_player": string }; Returns: Database["public"]['Enums']["level"]
                           },
"promote_waitlist":
{ Args: { "p_category": string }; Returns: number
                           },
"publish_draw":
{ Args: { "p_courts"?: (string)[],"p_draw": string,"p_match_minutes"?: number,"p_start_at"?: string }; Returns: number
                           },
"publish_rating_run":
{ Args: { "p_run": number }; Returns: undefined
                           },
"queue_rating_run":
{ Args: { "p_reason": string }; Returns: undefined
                           },
"queue_recompute":
{ Args: { "p_reason": string }; Returns: undefined
                           },
"recognise_tournament":
{ Args: { "p_reason": string,"p_recognised": boolean,"p_tournament": string }; Returns: undefined
                           },
"recompute_levels":
{ Args: { "p_player"?: string }; Returns: number
                           },
"register_solo":
{ Args: { "p_category": string }; Returns: string
                           },
"register_team":
{ Args: { "p_category": string,"p_partner": string }; Returns: string
                           },
"registration_open":
{ Args: { "t_id": string }; Returns: boolean
                           },
"release_rating_step":
{ Args: { "p_error"?: string,"p_fatal"?: boolean,"p_phase": string,"p_run": number }; Returns: undefined
                           },
"require_admin_reason":
{ Args: { "p_reason": string }; Returns: undefined
                           },
"require_host_of":
{ Args: { "p_allow_submitted"?: boolean,"p_tournament": string }; Returns: {
              "cancel_reason": string | null,
"city": string,
"created_at": string,
"description": string,
"ends_on": string,
"host_user": string,
"id": string,
"name": string,
"poster_url": string | null,
"recognised": boolean,
"recognised_at": string | null,
"registration_closes_at": string | null,
"starts_on": string,
"status": Database["public"]['Enums']["tournament_status"],
"stream_url": string | null,
"submitted_at": string | null,
"updated_at": string,
"venue": string
            }
                          SetofOptions: {
        from: "*"
        to: "tournaments"
        isOneToOne: true
        isSetofReturn: false
      } },
"require_player":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"reschedule_tournament":
{ Args: { "p_ends_on": string,"p_reason": string,"p_starts_on": string,"p_tournament": string }; Returns: undefined
                           },
"resolve_player":
{ Args: { "p": string }; Returns: string
                           },
"respond_partner_request":
{ Args: { "p_accept": boolean,"p_request": string }; Returns: string
                           },
"review_sandbag_flag":
{ Args: { "p_note": string,"p_player": string,"p_run": number }; Returns: undefined
                           },
"revoke_host":
{ Args: { "p_email": string,"p_reason": string }; Returns: undefined
                           },
"revoke_scorer":
{ Args: { "p_email": string,"p_tournament": string }; Returns: undefined
                           },
"round_label":
{ Args: { "p_idx": number,"p_round": number,"p_rounds": number }; Returns: string
                           },
"score_problem":
{ Args: { "p_final": boolean,"p_scoring": string,"p_sets": Json }; Returns: string
                           },
"score_winner":
{ Args: { "p_scoring": string,"p_sets": Json }; Returns: string
                           },
"search_partners":
{ Args: { "p_category": string,"p_query": string }; Returns: {
              "city": string,"full_name": string,"level": Database["public"]['Enums']["level"],"player_id": string,"rating": number,"reason": string,"status": string
            }[]
                           },
"set_category_scoring":
{ Args: { "p_category": string,"p_scoring": string }; Returns: undefined
                           },
"set_complete":
{ Args: { "a": number,"b": number,"p_idx": number,"p_scoring": string }; Returns: boolean
                           },
"set_courts":
{ Args: { "p_courts": Json,"p_stream_url"?: string,"p_tournament": string }; Returns: undefined
                           },
"set_level_floor":
{ Args: { "p_division": Database["public"]['Enums']["division"],"p_floor": Database["public"]['Enums']["level"],"p_player": string,"p_reason": string }; Returns: undefined
                           },
"set_match_details":
{ Args: { "p_court"?: string,"p_match": string,"p_scheduled_at"?: string,"p_sides"?: Json,"p_video_url": string }; Returns: undefined
                           },
"host_edit_match":
{ Args: { "p_court"?: string,"p_entry_a"?: string,"p_entry_b"?: string,"p_match": string,"p_round_label"?: string,"p_scheduled_at"?: string }; Returns: undefined
                           },
"host_edit_knockout":
{ Args: { "p_label"?: string,"p_node": string,"p_source_a"?: string,"p_source_b"?: string }; Returns: undefined
                           },
"swap_published_teams":
{ Args: { "p_draw": string,"p_entry_1": string,"p_entry_2": string }; Returns: undefined
                           },
"move_match_court":
{ Args: { "p_court": string,"p_match": string }; Returns: undefined
                           },
"shift_schedule":
{ Args: { "p_court"?: string,"p_from"?: string,"p_minutes": number,"p_tournament": string }; Returns: number
                           },
"set_match_result":
{ Args: { "p_match": string,"p_reason": string,"p_result": string,"p_winner": string }; Returns: Json
                           },
"set_player_removed":
{ Args: { "p_player": string,"p_reason": string,"p_removed": boolean }; Returns: undefined
                           },
"set_rating_config":
{ Args: { "p_division": Database["public"]['Enums']["division"],"p_hysteresis": number,"p_medium_min": number,"p_pro_min": number,"p_reason": string }; Returns: undefined
                           },
"set_tournament_status":
{ Args: { "p_status": Database["public"]['Enums']["tournament_status"],"p_tournament": string }; Returns: undefined
                           },
"sets_to_win":
{ Args: { "p_scoring": string }; Returns: number
                           },
"submit_tournament":
{ Args: { "p_tournament": string }; Returns: undefined
                           },
"swap_draw_teams":
{ Args: { "p_draw": string,"p_entry_1": string,"p_entry_2": string }; Returns: undefined
                           },
"team_block_reason":
{ Args: { "p_category": string,"p_me": string,"p_partner": string }; Returns: string
                           },
"team_rules_problem":
{ Args: { "p_category": string,"p_me": string,"p_partner": string,"p_third_person"?: boolean }; Returns: string
                           },
"tick_email":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"tick_rating_job":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"unpublish_draw":
{ Args: { "p_draw": string,"p_reason": string }; Returns: undefined
                           },
"update_live_score":
{ Args: { "p_live"?: Json,"p_match": string,"p_sets": Json,"p_status"?: Database["public"]['Enums']["match_status"] }; Returns: undefined
                           },
"update_tournament":
{ Args: { "p_description": string,"p_ends_on": string,"p_name": string,"p_registration_closes_at": string,"p_starts_on": string,"p_tournament": string,"p_venue": string }; Returns: undefined
                           },
"upsert_category":
{ Args: { "p_division": Database["public"]['Enums']["division"],"p_entry_fee"?: number,"p_format"?: string,"p_level": Database["public"]['Enums']["level"],"p_max_teams": number,"p_tournament": string }; Returns: string
                           },
"void_match":
{ Args: { "p_match": string,"p_reason": string }; Returns: undefined
                           },
"whoami":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"withdraw_entry":
{ Args: { "p_entry": string }; Returns: undefined
                           },
"write_audit":
{ Args: { "p_action": string,"p_detail": Json,"p_reason"?: string }; Returns: undefined
                           }
          }
          Enums: {
            "division": "MD"|"WD"|"XD"|"OD","entry_status": "pending_partner"|"confirmed"|"solo_pool"|"withdrawn"|"cancelled"|"waitlisted","gender": "M"|"F","level": "beginner"|"medium"|"pro","match_stage": "group"|"knockout"|"plate"|"league"|"americano"|"supertiebreak","match_status": "scheduled"|"live"|"final"|"voided","request_status": "pending"|"accepted"|"declined"|"expired"|"cancelled","run_status": "queued"|"running"|"done"|"failed","tournament_status": "draft"|"open"|"closed"|"live"|"completed"|"submitted"|"cancelled"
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
            "division": ["MD", "WD", "XD"],"entry_status": ["pending_partner", "confirmed", "solo_pool", "withdrawn", "cancelled", "waitlisted"],"gender": ["M", "F"],"level": ["beginner", "medium", "pro"],"match_stage": ["group", "knockout", "plate", "league", "americano", "supertiebreak"],"match_status": ["scheduled", "live", "final", "voided"],"request_status": ["pending", "accepted", "declined", "expired", "cancelled"],"run_status": ["queued", "running", "done", "failed"],"tournament_status": ["draft", "open", "closed", "live", "completed", "submitted", "cancelled"]
          }
        }
} as const
