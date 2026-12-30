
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
                "match_clips": {
                  Row: {
                    "id": string,"match_id": string,"rally_id": number,"set_no": number,"game_no": number,"games": number[],"point_score": string,"server": string | null,"winner": string,"leverage": string,"won_set": boolean,"won_match": boolean,"duration_s": number,"highlight_rank": number | null,"storage_path": string
                  }
                  Insert: {
                    "id"?: string,"match_id"?: string,"rally_id"?: number,"set_no"?: number,"game_no"?: number,"games"?: number[],"point_score"?: string,"server"?: string | null,"winner"?: string,"leverage"?: string,"won_set"?: boolean,"won_match"?: boolean,"duration_s"?: number,"highlight_rank"?: number | null,"storage_path"?: string
                  }
                  Update: {
                    "id"?: string,"match_id"?: string,"rally_id"?: number,"set_no"?: number,"game_no"?: number,"games"?: number[],"point_score"?: string,"server"?: string | null,"winner"?: string,"leverage"?: string,"won_set"?: boolean,"won_match"?: boolean,"duration_s"?: number,"highlight_rank"?: number | null,"storage_path"?: string
                  }
                  Relationships: []
                },
                "player_video_terms": {
                  Row: {
                    "player_id": string,"is_minor": boolean,"guardian_name": string | null,"agreed_at": string
                  }
                  Insert: {
                    "player_id"?: string,"is_minor"?: boolean,"guardian_name"?: string | null,"agreed_at"?: string
                  }
                  Update: {
                    "player_id"?: string,"is_minor"?: boolean,"guardian_name"?: string | null,"agreed_at"?: string
                  }
                  Relationships: []
                },
                "vision_jobs": {
                  Row: {
                    "id": string,"match_id": string,"status": string,"stage": string,"error": string | null,"near_team": string,"first_point_end_s": number | null,"attempts": number,"worker": string | null,"version": string | null,"requested_by": string | null,"requested_at": string,"heartbeat_at": string | null,"finished_at": string | null
                  }
                  Insert: {
                    "id"?: string,"match_id"?: string,"status"?: string,"stage"?: string,"error"?: string | null,"near_team"?: string,"first_point_end_s"?: number | null,"attempts"?: number,"worker"?: string | null,"version"?: string | null,"requested_by"?: string | null,"requested_at"?: string,"heartbeat_at"?: string | null,"finished_at"?: string | null
                  }
                  Update: {
                    "id"?: string,"match_id"?: string,"status"?: string,"stage"?: string,"error"?: string | null,"near_team"?: string,"first_point_end_s"?: number | null,"attempts"?: number,"worker"?: string | null,"version"?: string | null,"requested_by"?: string | null,"requested_at"?: string,"heartbeat_at"?: string | null,"finished_at"?: string | null
                  }
                  Relationships: []
                },
            "food_items": {
                  Row: {
                    "id": string,"stall_id": string,"name": string,"description": string,"section": string,"veg": boolean,"price": number,"available": boolean,"sort": number,"created_at": string
                  }
                  Insert: {
                    "id"?: string,"stall_id": string,"name": string,"description"?: string,"section"?: string,"veg"?: boolean,"price": number,"available"?: boolean,"sort"?: number,"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"stall_id"?: string,"name"?: string,"description"?: string,"section"?: string,"veg"?: boolean,"price"?: number,"available"?: boolean,"sort"?: number,"created_at"?: string
                  }
                  Relationships: []
                },"food_orders": {
                  Row: {
                    "id": string,"stall_id": string,"tournament_id": string,"number": number,"code": string,"user_id": string | null,"name": string,"phone": string,"items": Json,"note": string,"fulfilment": string,"court": string | null,"pay_mode": string,"subtotal": number,"delivery_fee": number,"total": number,"paid": boolean,"status": Database["public"]['Enums']["food_order_status"],"times": Json,"cancel_reason": string | null,"created_at": string
                  }
                  Insert: {
                    "id"?: string,"stall_id": string,"tournament_id": string,"number": number,"code": string,"user_id"?: string | null,"name": string,"phone": string,"items": Json,"note"?: string,"fulfilment": string,"court"?: string | null,"pay_mode": string,"subtotal": number,"delivery_fee"?: number,"total": number,"paid"?: boolean,"status"?: Database["public"]['Enums']["food_order_status"],"times"?: Json,"cancel_reason"?: string | null,"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"stall_id"?: string,"tournament_id"?: string,"number"?: number,"code"?: string,"user_id"?: string | null,"name"?: string,"phone"?: string,"items"?: Json,"note"?: string,"fulfilment"?: string,"court"?: string | null,"pay_mode"?: string,"subtotal"?: number,"delivery_fee"?: number,"total"?: number,"paid"?: boolean,"status"?: Database["public"]['Enums']["food_order_status"],"times"?: Json,"cancel_reason"?: string | null,"created_at"?: string
                  }
                  Relationships: []
                },"xb_nodes": {
                  Row: {
                    "id": string,"draw_id": string,"bracket": string,"round": number,"idx": number,"label": string,"entry_a": string | null,"entry_b": string | null,"a_bye": boolean,"b_bye": boolean,"match_id": string | null,"winner_entry": string | null,"needed": boolean
                  }
                  Insert: {
                    "id"?: string,"draw_id"?: string,"bracket"?: string,"round"?: number,"idx"?: number,"label"?: string,"entry_a"?: string | null,"entry_b"?: string | null,"a_bye"?: boolean,"b_bye"?: boolean,"match_id"?: string | null,"winner_entry"?: string | null,"needed"?: boolean
                  }
                  Update: {
                    "id"?: string,"draw_id"?: string,"bracket"?: string,"round"?: number,"idx"?: number,"label"?: string,"entry_a"?: string | null,"entry_b"?: string | null,"a_bye"?: boolean,"b_bye"?: boolean,"match_id"?: string | null,"winner_entry"?: string | null,"needed"?: boolean
                  }
                  Relationships: []
                },"ladder_positions": {
                  Row: {
                    "category_id": string,"entry_id": string,"position": number
                  }
                  Insert: {
                    "category_id"?: string,"entry_id"?: string,"position"?: number
                  }
                  Update: {
                    "category_id"?: string,"entry_id"?: string,"position"?: number
                  }
                  Relationships: []
                },"ladder_challenges": {
                  Row: {
                    "id": string,"category_id": string,"challenger": string,"challenged": string,"status": string,"created_at": string,"respond_by": string,"responded_at": string | null,"match_id": string | null
                  }
                  Insert: {
                    "id"?: string,"category_id"?: string,"challenger"?: string,"challenged"?: string,"status"?: string,"created_at"?: string,"respond_by"?: string,"responded_at"?: string | null,"match_id"?: string | null
                  }
                  Update: {
                    "id"?: string,"category_id"?: string,"challenger"?: string,"challenged"?: string,"status"?: string,"created_at"?: string,"respond_by"?: string,"responded_at"?: string | null,"match_id"?: string | null
                  }
                  Relationships: []
                },"squads": {
                  Row: {
                    "id": string,"category_id": string,"name": string,"created_at": string,"captain": string | null
                  }
                  Insert: {
                    "id"?: string,"category_id"?: string,"name"?: string,"created_at"?: string,"captain"?: string | null
                  }
                  Update: {
                    "id"?: string,"category_id"?: string,"name"?: string,"created_at"?: string,"captain"?: string | null
                  }
                  Relationships: []
                },"squad_players": {
                  Row: {
                    "squad_id": string,"category_id": string,"player_id": string
                  }
                  Insert: {
                    "squad_id"?: string,"category_id"?: string,"player_id"?: string
                  }
                  Update: {
                    "squad_id"?: string,"category_id"?: string,"player_id"?: string
                  }
                  Relationships: []
                },"ties": {
                  Row: {
                    "id": string,"category_id": string,"round": number,"home": string,"away": string,"scheduled_on": string | null,"starts_at": string | null,"court": string
                  }
                  Insert: {
                    "id"?: string,"category_id"?: string,"round"?: number,"home"?: string,"away"?: string,"scheduled_on"?: string | null,"starts_at"?: string | null,"court"?: string
                  }
                  Update: {
                    "id"?: string,"category_id"?: string,"round"?: number,"home"?: string,"away"?: string,"scheduled_on"?: string | null,"starts_at"?: string | null,"court"?: string
                  }
                  Relationships: []
                },"tie_rubbers": {
                  Row: {
                    "tie_id": string,"no": number,"kind": string,"home_players": string[] | null,"away_players": string[] | null,"match_id": string | null,"conceded": string | null
                  }
                  Insert: {
                    "tie_id"?: string,"no"?: number,"kind"?: string,"home_players"?: string[] | null,"away_players"?: string[] | null,"match_id"?: string | null,"conceded"?: string | null
                  }
                  Update: {
                    "tie_id"?: string,"no"?: number,"kind"?: string,"home_players"?: string[] | null,"away_players"?: string[] | null,"match_id"?: string | null,"conceded"?: string | null
                  }
                  Relationships: []
                },"tournament_sponsors": {
                  Row: {
                    "id": string,"tournament_id": string,"brand_name": string,"tier": string,"logo_url": string | null,"website": string | null,"tagline": string,"status": string,"sort": number,"created_at": string
                  }
                  Insert: {
                    "id"?: string,"tournament_id"?: string,"brand_name"?: string,"tier"?: string,"logo_url"?: string | null,"website"?: string | null,"tagline"?: string,"status"?: string,"sort"?: number,"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"tournament_id"?: string,"brand_name"?: string,"tier"?: string,"logo_url"?: string | null,"website"?: string | null,"tagline"?: string,"status"?: string,"sort"?: number,"created_at"?: string
                  }
                  Relationships: []
                },"food_invites": {
                  Row: {
                    "id": string,"tournament_id": string,"partner_id": string | null,"email": string | null,"place_name": string,"whatsapp": string | null,"note": string,"code": string,"status": Database["public"]["Enums"]["food_invite_status"],"reason": string | null,"invited_by": string | null,"stall_id": string | null,"created_at": string,"expires_at": string,"reminded_at": string | null,"responded_at": string | null
                  }
                  Insert: {
                    "id"?: string,"tournament_id"?: string,"partner_id"?: string | null,"email"?: string | null,"place_name"?: string,"whatsapp"?: string | null,"note"?: string,"code"?: string,"status"?: Database["public"]["Enums"]["food_invite_status"],"reason"?: string | null,"invited_by"?: string | null,"stall_id"?: string | null,"created_at"?: string,"expires_at"?: string,"reminded_at"?: string | null,"responded_at"?: string | null
                  }
                  Update: {
                    "id"?: string,"tournament_id"?: string,"partner_id"?: string | null,"email"?: string | null,"place_name"?: string,"whatsapp"?: string | null,"note"?: string,"code"?: string,"status"?: Database["public"]["Enums"]["food_invite_status"],"reason"?: string | null,"invited_by"?: string | null,"stall_id"?: string | null,"created_at"?: string,"expires_at"?: string,"reminded_at"?: string | null,"responded_at"?: string | null
                  }
                  Relationships: []
                },"food_stalls": {
                  Row: {
                    "id": string,"tournament_id": string,"name": string,"location": string,"upi_id": string | null,"whatsapp": string | null,"accepting": boolean,"pay_upi": boolean,"pay_counter": boolean,"delivery": boolean,"delivery_fee": number,"sort": number,"created_at": string,"partner_id": string | null,"removed_at": string | null,"paused_by_host": boolean
                  }
                  Insert: {
                    "id"?: string,"tournament_id": string,"name": string,"location"?: string,"upi_id"?: string | null,"whatsapp"?: string | null,"accepting"?: boolean,"pay_upi"?: boolean,"pay_counter"?: boolean,"delivery"?: boolean,"delivery_fee"?: number,"sort"?: number,"created_at"?: string,"partner_id"?: string | null,"removed_at"?: string | null,"paused_by_host"?: boolean
                  }
                  Update: {
                    "id"?: string,"tournament_id"?: string,"name"?: string,"location"?: string,"upi_id"?: string | null,"whatsapp"?: string | null,"accepting"?: boolean,"pay_upi"?: boolean,"pay_counter"?: boolean,"delivery"?: boolean,"delivery_fee"?: number,"sort"?: number,"created_at"?: string,"partner_id"?: string | null,"removed_at"?: string | null,"paused_by_host"?: boolean
                  }
                  Relationships: []
                },"admins": {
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
                    "category_id": string,"created_at": string,"created_by": string | null,"format": string,"group_size": number,"health": NonNullable<Json>,"id": string,"published_at": string | null,"published_by": string | null,"qualifiers": number,"seeding": string,"status": string,"tournament_id": string,"extra": string | null
                  }
                  Insert: {
                    "category_id": string,"created_at"?: string,"created_by"?: string | null,"format": string,"group_size"?: number,"health"?: NonNullable<Json>,"id"?: string,"published_at"?: string | null,"published_by"?: string | null,"qualifiers"?: number,"seeding"?: string,"status"?: string,"tournament_id": string,"extra"?: string | null
                  }
                  Update: {
                    "category_id"?: string,"created_at"?: string,"created_by"?: string | null,"format"?: string,"group_size"?: number,"health"?: NonNullable<Json>,"id"?: string,"published_at"?: string | null,"published_by"?: string | null,"qualifiers"?: number,"seeding"?: string,"status"?: string,"tournament_id"?: string,"extra"?: string | null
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
                },"host_applications": {
                  Row: {
                    "last_reconciled_at": string | null,"id": string,"user_id": string,"email": string,"plan_code": string,"amount_inr": number,"full_name": string,"phone": string,"club": string,"city": string,"usual_venue": string,"gstin": string,"billing_name": string,"status": string,"payment_link_id": string | null,"payment_link_url": string | null,"created_at": string,"paid_at": string | null
                  }
                  Insert: {
                    "last_reconciled_at"?: string | null,"id"?: string,"user_id": string,"email": string,"plan_code": string,"amount_inr": number,"full_name": string,"phone": string,"club": string,"city": string,"usual_venue"?: string,"gstin"?: string,"billing_name"?: string,"status"?: string,"payment_link_id"?: string | null,"payment_link_url"?: string | null,"created_at"?: string,"paid_at"?: string | null
                  }
                  Update: {
                    "last_reconciled_at"?: string | null,"id"?: string,"user_id"?: string,"email"?: string,"plan_code"?: string,"amount_inr"?: number,"full_name"?: string,"phone"?: string,"club"?: string,"city"?: string,"usual_venue"?: string,"gstin"?: string,"billing_name"?: string,"status"?: string,"payment_link_id"?: string | null,"payment_link_url"?: string | null,"created_at"?: string,"paid_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"host_plans": {
                  Row: {
                    "code": string,"name": string,"blurb": string,"price_inr": number,"tournament_quota": number | null,"duration_days": number | null,"billing": string,"features": string[],"recommended": boolean,"sort": number,"active": boolean
                  }
                  Insert: {
                    "code": string,"name": string,"blurb"?: string,"price_inr": number,"tournament_quota"?: number | null,"duration_days"?: number | null,"billing": string,"features"?: string[],"recommended"?: boolean,"sort"?: number,"active"?: boolean
                  }
                  Update: {
                    "code"?: string,"name"?: string,"blurb"?: string,"price_inr"?: number,"tournament_quota"?: number | null,"duration_days"?: number | null,"billing"?: string,"features"?: string[],"recommended"?: boolean,"sort"?: number,"active"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"host_subscriptions": {
                  Row: {
                    "id": string,"email": string,"user_id": string | null,"plan_code": string,"tournament_quota": number | null,"starts_at": string,"ends_at": string | null,"application_id": string | null,"payment_id": string | null,"amount_inr": number,"revoked_at": string | null,"revoked_by": string | null,"ended_notified_at": string | null,"created_at": string
                  }
                  Insert: {
                    "id"?: string,"email": string,"user_id"?: string | null,"plan_code": string,"tournament_quota"?: number | null,"starts_at"?: string,"ends_at"?: string | null,"application_id"?: string | null,"payment_id"?: string | null,"amount_inr": number,"revoked_at"?: string | null,"revoked_by"?: string | null,"ended_notified_at"?: string | null,"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"email"?: string,"user_id"?: string | null,"plan_code"?: string,"tournament_quota"?: number | null,"starts_at"?: string,"ends_at"?: string | null,"application_id"?: string | null,"payment_id"?: string | null,"amount_inr"?: number,"revoked_at"?: string | null,"revoked_by"?: string | null,"ended_notified_at"?: string | null,"created_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"payment_issues": {
                  Row: {
                    "id": number,"application_id": string | null,"payment_id": string,"problem": string,"created_at": string
                  }
                  Insert: {
                    "id"?: number,"application_id"?: string | null,"payment_id"?: string,"problem": string,"created_at"?: string
                  }
                  Update: {
                    "id"?: number,"application_id"?: string | null,"payment_id"?: string,"problem"?: string,"created_at"?: string
                  }
                  Relationships: [
                    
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
                    "a1": string,"a1_side": string | null,"a2": string,"a2_side": string | null,"b1": string,"b1_side": string | null,"b2": string,"b2_side": string | null,"bracket_node": string | null,"category_id": string,"court": string,"created_at": string,"draw_id": string | null,"draw_round": number | null,"entry_a": string | null,"entry_b": string | null,"finished_at": string | null,"games_a": number,"games_b": number,"group_label": string | null,"id": string,"live_state": NonNullable<Json>,"played_on": string,"result": string,"result_note": string | null,"round_label": string,"scheduled_at": string | null,"score_updated_at": string | null,"score_updated_by": string | null,"sets": NonNullable<Json>,"stage": Database["public"]['Enums']["match_stage"],"started_at": string | null,"status": Database["public"]['Enums']["match_status"],"tournament_id": string,"updated_at": string,"version": number,"video_url": string | null,"void_reason": string | null,"winner": string | null,"match_state": Json | null,"pb_system": string | null,"video_uri": string | null,"video_offset_ms": number | null,"court_id": string | null,"point_scoring_required": boolean
                  }
                  Insert: {
                    "a1": string,"a1_side"?: string | null,"a2": string,"a2_side"?: string | null,"b1": string,"b1_side"?: string | null,"b2": string,"b2_side"?: string | null,"bracket_node"?: string | null,"category_id": string,"court"?: string,"created_at"?: string,"draw_id"?: string | null,"draw_round"?: number | null,"entry_a"?: string | null,"entry_b"?: string | null,"finished_at"?: string | null,"games_a"?: number,"games_b"?: number,"group_label"?: string | null,"id"?: string,"live_state"?: NonNullable<Json>,"played_on": string,"result"?: string,"result_note"?: string | null,"round_label"?: string,"scheduled_at"?: string | null,"score_updated_at"?: string | null,"score_updated_by"?: string | null,"sets"?: NonNullable<Json>,"stage"?: Database["public"]['Enums']["match_stage"],"started_at"?: string | null,"status"?: Database["public"]['Enums']["match_status"],"tournament_id": string,"updated_at"?: string,"version"?: number,"video_url"?: string | null,"void_reason"?: string | null,"winner"?: string | null,"video_uri"?: string | null,"video_offset_ms"?: number | null,"court_id"?: string | null,"point_scoring_required"?: boolean
                  }
                  Update: {
                    "a1"?: string,"a1_side"?: string | null,"a2"?: string,"a2_side"?: string | null,"b1"?: string,"b1_side"?: string | null,"b2"?: string,"b2_side"?: string | null,"bracket_node"?: string | null,"category_id"?: string,"court"?: string,"created_at"?: string,"draw_id"?: string | null,"draw_round"?: number | null,"entry_a"?: string | null,"entry_b"?: string | null,"finished_at"?: string | null,"games_a"?: number,"games_b"?: number,"group_label"?: string | null,"id"?: string,"live_state"?: NonNullable<Json>,"played_on"?: string,"result"?: string,"result_note"?: string | null,"round_label"?: string,"scheduled_at"?: string | null,"score_updated_at"?: string | null,"score_updated_by"?: string | null,"sets"?: NonNullable<Json>,"stage"?: Database["public"]['Enums']["match_stage"],"started_at"?: string | null,"status"?: Database["public"]['Enums']["match_status"],"tournament_id"?: string,"updated_at"?: string,"version"?: number,"video_url"?: string | null,"void_reason"?: string | null,"winner"?: string | null,"video_uri"?: string | null,"video_offset_ms"?: number | null,"court_id"?: string | null,"point_scoring_required"?: boolean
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
                },"notifications": {
                  Row: {
                    "id": number,"player_id": string,"kind": string,"data": Json,"created_at": string,"read_at": string | null
                  }
                  Insert: {
                    "id"?: number,"player_id": string,"kind": string,"data"?: Json,"created_at"?: string,"read_at"?: string | null
                  }
                  Update: {
                    "id"?: number,"player_id"?: string,"kind"?: string,"data"?: Json,"created_at"?: string,"read_at"?: string | null
                  }
                  Relationships: []
                },"tournament_announcements": {
                  Row: {
                    "include_new": boolean,"id": string,"tournament_id": string,"posted_by": string | null,"title": string,"body": string,"recipients": number,"created_at": string
                  }
                  Insert: {
                    "include_new"?: boolean,"id"?: string,"tournament_id": string,"posted_by"?: string | null,"title": string,"body": string,"recipients"?: number,"created_at"?: string
                  }
                  Update: {
                    "include_new"?: boolean,"id"?: string,"tournament_id"?: string,"posted_by"?: string | null,"title"?: string,"body"?: string,"recipients"?: number,"created_at"?: string
                  }
                  Relationships: []
                },"partner_requests": {
                  Row: {
                    "category_id": string,"closed_reason": string | null,"created_at": string,"entry_id": string,"expires_at": string,"from_player": string,"id": string,"responded_at": string | null,"status": Database["public"]['Enums']["request_status"],"to_player": string,"tournament_id": string
                  }
                  Insert: {
                    "category_id": string,"closed_reason"?: string | null,"created_at"?: string,"entry_id": string,"expires_at"?: string,"from_player": string,"id"?: string,"responded_at"?: string | null,"status"?: Database["public"]['Enums']["request_status"],"to_player": string,"tournament_id": string
                  }
                  Update: {
                    "category_id"?: string,"closed_reason"?: string | null,"created_at"?: string,"entry_id"?: string,"expires_at"?: string,"from_player"?: string,"id"?: string,"responded_at"?: string | null,"status"?: Database["public"]['Enums']["request_status"],"to_player"?: string,"tournament_id"?: string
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
                },"rating_settings": {
                  Row: {
                    "id": boolean,"levels_from": string,"updated_at": string,"review_runs": boolean,"promote_min_matches": number,"promote_percentile": number,"promote_min_group": number
                  }
                  Insert: {
                    "id"?: boolean,"levels_from"?: string,"updated_at"?: string,"review_runs"?: boolean,"promote_min_matches"?: number,"promote_percentile"?: number,"promote_min_group"?: number
                  }
                  Update: {
                    "id"?: boolean,"levels_from"?: string,"updated_at"?: string,"review_runs"?: boolean,"promote_min_matches"?: number,"promote_percentile"?: number,"promote_min_group"?: number
                  }
                  Relationships: [
                  ]
                },"player_promotions": {
                  Row: {
                    "player_id": string,"level": Database["public"]['Enums']["level"],"from_level": Database["public"]['Enums']["level"],"run_id": number | null,"promoted_at": string
                  }
                  Insert: {
                    "player_id": string,"level": Database["public"]['Enums']["level"],"from_level": Database["public"]['Enums']["level"],"run_id"?: number | null,"promoted_at"?: string
                  }
                  Update: {
                    "player_id"?: string,"level"?: Database["public"]['Enums']["level"],"from_level"?: Database["public"]['Enums']["level"],"run_id"?: number | null,"promoted_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "player_promotions_player_id_fkey"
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
                    "aliases": (string)[],"avatar_url": string | null,"city": string,"created_at": string,"full_name": string,"gender": Database["public"]['Enums']["gender"],"id": string,"merged_into": string | null,"removed_at": string | null,"updated_at": string,"user_id": string | null,"sports": string[],"handedness": string | null,"preferred_side": string | null,"video_consent": boolean,"guardian_consent": boolean,"consent_at": string | null,"dossier_public": boolean
                  }
                  Insert: {
                    "aliases"?: (string)[],"avatar_url"?: string | null,"city"?: string,"created_at"?: string,"full_name": string,"gender": Database["public"]['Enums']["gender"],"id"?: string,"merged_into"?: string | null,"removed_at"?: string | null,"updated_at"?: string,"user_id"?: string | null,"sports"?: string[],"handedness"?: string | null,"preferred_side"?: string | null,"video_consent"?: boolean,"guardian_consent"?: boolean,"consent_at"?: string | null,"dossier_public"?: boolean
                  }
                  Update: {
                    "aliases"?: (string)[],"avatar_url"?: string | null,"city"?: string,"created_at"?: string,"full_name"?: string,"gender"?: Database["public"]['Enums']["gender"],"id"?: string,"merged_into"?: string | null,"removed_at"?: string | null,"updated_at"?: string,"user_id"?: string | null,"sports"?: string[],"handedness"?: string | null,"preferred_side"?: string | null,"video_consent"?: boolean,"guardian_consent"?: boolean,"consent_at"?: string | null,"dossier_public"?: boolean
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
                    "components": number | null,"engine_version": string | null,"error": string | null,"failures": number,"finished_at": string | null,"gamma": number,"heartbeat_at": string | null,"id": number,"lease_until": string | null,"match_signature": string | null,"n_matches": number | null,"n_players": number | null,"optimiser": Json | null,"phase": string,"published": boolean,"queued_at": string,"reason": string,"requested_by": string | null,"started_at": string | null,"status": Database["public"]['Enums']["run_status"],"steps": number,"tau": number,"reviewed_by": string | null,"reviewed_at": string | null,"review_note": string | null
                  }
                  Insert: {
                    "components"?: number | null,"engine_version"?: string | null,"error"?: string | null,"failures"?: number,"finished_at"?: string | null,"gamma"?: number,"heartbeat_at"?: string | null,"id"?: never,"lease_until"?: string | null,"match_signature"?: string | null,"n_matches"?: number | null,"n_players"?: number | null,"optimiser"?: Json | null,"phase"?: string,"published"?: boolean,"queued_at"?: string,"reason"?: string,"requested_by"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["run_status"],"steps"?: number,"tau"?: number,"reviewed_by"?: string | null,"reviewed_at"?: string | null,"review_note"?: string | null
                  }
                  Update: {
                    "components"?: number | null,"engine_version"?: string | null,"error"?: string | null,"failures"?: number,"finished_at"?: string | null,"gamma"?: number,"heartbeat_at"?: string | null,"id"?: never,"lease_until"?: string | null,"match_signature"?: string | null,"n_matches"?: number | null,"n_players"?: number | null,"optimiser"?: Json | null,"phase"?: string,"published"?: boolean,"queued_at"?: string,"reason"?: string,"requested_by"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["run_status"],"steps"?: number,"tau"?: number,"reviewed_by"?: string | null,"reviewed_at"?: string | null,"review_note"?: string | null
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
                    "division": Database["public"]['Enums']["division"],"entry_fee": number,"final_scoring": string | null,"format": string,"id": string,"knockout_scoring": string | null,"semi_scoring": string | null,"level": Database["public"]['Enums']["level"],"max_teams": number,"scoring": string,"tournament_id": string,"social_courts": number | null,"ladder_range": number,"ladder_days": number,"league_rubbers": string[],"league_deciders": boolean,"league_min_apps": number,"league_decider_rules": string | null,"league_decider_system": string | null,"league_decider_team": boolean
                  }
                  Insert: {
                    "division": Database["public"]['Enums']["division"],"entry_fee"?: number,"format"?: string,"id"?: string,"level": Database["public"]['Enums']["level"],"max_teams": number,"scoring"?: string,"tournament_id": string,"social_courts"?: number | null,"ladder_range"?: number,"ladder_days"?: number,"league_rubbers"?: string[],"league_deciders"?: boolean,"league_min_apps"?: number,"league_decider_rules"?: string | null,"league_decider_system"?: string | null,"league_decider_team"?: boolean
                  }
                  Update: {
                    "division"?: Database["public"]['Enums']["division"],"entry_fee"?: number,"format"?: string,"id"?: string,"level"?: Database["public"]['Enums']["level"],"max_teams"?: number,"scoring"?: string,"tournament_id"?: string,"social_courts"?: number | null,"ladder_range"?: number,"ladder_days"?: number,"league_rubbers"?: string[],"league_deciders"?: boolean,"league_min_apps"?: number,"league_decider_rules"?: string | null,"league_decider_system"?: string | null,"league_decider_team"?: boolean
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
                    "id": string,"name": string,"sort": number,"stream_url": string | null,"tournament_id": string,"calibration": Json | null,"calibrated_at": string | null,"camera_note": string | null
                  }
                  Insert: {
                    "id"?: string,"name": string,"sort"?: number,"stream_url"?: string | null,"tournament_id": string,"calibration"?: Json | null,"calibrated_at"?: string | null,"camera_note"?: string | null
                  }
                  Update: {
                    "id"?: string,"name"?: string,"sort"?: number,"stream_url"?: string | null,"tournament_id"?: string,"calibration"?: Json | null,"calibrated_at"?: string | null,"camera_note"?: string | null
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
                    "subscription_id": string | null,"cancel_reason": string | null,"city": string,"created_at": string,"description": string,"ends_on": string,"host_user": string,"id": string,"name": string,"poster_url": string | null,"recognised": boolean,"recognised_at": string | null,"registration_closes_at": string | null,"starts_on": string,"status": Database["public"]['Enums']["tournament_status"],"stream_url": string | null,"submitted_at": string | null,"updated_at": string,"venue": string,"sport": string,"pb_system": string | null,"is_test": boolean
                  }
                  Insert: {
                    "subscription_id"?: string | null,"cancel_reason"?: string | null,"city"?: string,"created_at"?: string,"description"?: string,"ends_on": string,"host_user": string,"id"?: string,"name": string,"poster_url"?: string | null,"recognised"?: boolean,"recognised_at"?: string | null,"registration_closes_at"?: string | null,"starts_on": string,"status"?: Database["public"]['Enums']["tournament_status"],"stream_url"?: string | null,"submitted_at"?: string | null,"updated_at"?: string,"venue"?: string,"sport"?: string,"pb_system"?: string | null,"is_test"?: boolean
                  }
                  Update: {
                    "subscription_id"?: string | null,"cancel_reason"?: string | null,"city"?: string,"created_at"?: string,"description"?: string,"ends_on"?: string,"host_user"?: string,"id"?: string,"name"?: string,"poster_url"?: string | null,"recognised"?: boolean,"recognised_at"?: string | null,"registration_closes_at"?: string | null,"starts_on"?: string,"status"?: Database["public"]['Enums']["tournament_status"],"stream_url"?: string | null,"submitted_at"?: string | null,"updated_at"?: string,"venue"?: string,"sport"?: string,"pb_system"?: string | null,"is_test"?: boolean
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
                "match_report": { Args: { "p_match": string }; Returns: Json | null },
                "player_movement": { Args: { "p_player": string }; Returns: { "match_id": string; "played_on": string; "tournament": string; "distance_m": number; "net_share": number; "minutes": number }[] },
                "log_report_use": { Args: { "p_match": string; "p_kind": string }; Returns: undefined },
                "set_my_video_choice": { Args: { "p_consent": boolean; "p_is_minor"?: boolean; "p_guardian_name"?: string; "p_public"?: boolean }; Returns: undefined },
                "request_match_report": { Args: { "p_match": string; "p_near_team": string; "p_video_uri"?: string; "p_first_point_end_s"?: number }; Returns: string },
            "cancel_food_order":
{ Args: { "p_code": string,"p_order": string }; Returns: undefined
                           },
"food_order_status":
{ Args: { "p_code": string,"p_order": string }; Returns: Json
                           },
"host_delete_food_item":
{ Args: { "p_item": string }; Returns: undefined
                           },
"host_delete_food_stall":
{ Args: { "p_stall": string }; Returns: undefined
                           },
"host_reset_kitchen":
{ Args: { "p_stall": string }; Returns: Json
                           },
"host_save_food_item":
{ Args: { "p_item": string | null,"p_stall": string,"p_value": Json }; Returns: string
                           },
"host_save_food_stall":
{ Args: { "p_stall": string | null,"p_tournament": string,"p_value": Json }; Returns: string
                           },
"kitchen_board":
{ Args: { "p_pin": string,"p_token": string }; Returns: Json
                           },
"save_food_partner":
{ Args: { "p_value": Json }; Returns: string },
"save_food_partner_menu":
{ Args: { "p_items": Json }; Returns: number },
"partner_dashboard":
{ Args: Record<PropertyKey, never>; Returns: Json },
"partner_staff_pin":
{ Args: { "p_stall": string }; Returns: Json },
"food_invite_view":
{ Args: { "p_invite": string,"p_code"?: string | null }; Returns: Json },
"respond_food_invite":
{ Args: { "p_invite": string,"p_code": string | null,"p_accept": boolean,"p_reason"?: string | null,"p_items"?: string[] | null,"p_delivery"?: boolean,"p_delivery_fee"?: number }; Returns: Json },
"search_food_partners":
{ Args: { "p_query"?: string }; Returns: { "id": string,"name": string,"area": string,"cuisines": string[],"events": number,"orders": number,"items": number }[] },
"host_sponsors":
{ Args: { "p_tournament": string }; Returns: Json[] },
"host_invite_brand":
{ Args: { "p_tournament": string,"p_name": string,"p_tier"?: string,"p_email"?: string | null,"p_whatsapp"?: string | null,"p_ask"?: string }; Returns: Json },
"host_add_sponsor":
{ Args: { "p_tournament": string,"p_name": string,"p_tier"?: string,"p_logo_url"?: string | null,"p_website"?: string | null,"p_tagline"?: string,"p_offer"?: string,"p_amount"?: number | null }; Returns: string },
"host_set_sponsor":
{ Args: { "p_sponsor": string,"p_action": string,"p_sort"?: number | null }; Returns: undefined },
"brand_invite_view":
{ Args: { "p_invite": string,"p_code": string }; Returns: Json },
"respond_brand_invite":
{ Args: { "p_invite": string,"p_code": string,"p_accept": boolean,"p_name"?: string | null,"p_logo_url"?: string | null,"p_website"?: string | null,"p_tagline"?: string,"p_offer"?: string,"p_reason"?: string | null }; Returns: Json },
"search_brand_directory":
{ Args: { "p_tournament": string,"p_query"?: string }; Returns: { "id": string,"name": string,"category": string,"website": string | null,"email": string | null,"whatsapp": string | null,"phone": string,"contact_note": string,"invited": boolean }[] },
"search_food_places":
{ Args: { "p_tournament": string,"p_query"?: string }; Returns: { "id": string,"name": string,"category": string,"area": string,"rating": number | null,"reviews": number | null,"has_email": boolean,"has_phone": boolean,"maps_url": string | null,"invited": boolean }[] },
"host_invite_food_place":
{ Args: { "p_tournament": string,"p_place": string,"p_note"?: string }; Returns: Json },
"host_invite_food_partner":
{ Args: { "p_tournament": string,"p_partner"?: string | null,"p_email"?: string | null,"p_name"?: string | null,"p_whatsapp"?: string | null,"p_note"?: string }; Returns: Json },
"host_cancel_food_invite":
{ Args: { "p_invite": string }; Returns: undefined },
"host_remind_food_invite":
{ Args: { "p_invite": string }; Returns: Json },
"host_food_invite_code":
{ Args: { "p_invite": string }; Returns: string },
"host_remove_food_stall":
{ Args: { "p_stall": string }; Returns: undefined },
"host_pause_food":
{ Args: { "p_tournament": string,"p_paused": boolean }; Returns: number },
"set_my_play_profile":
{ Args: { "p_handedness": string,"p_side": string }; Returns: undefined },
"set_my_video_consent":
{ Args: { "p_consent": boolean,"p_dossier_public"?: boolean,"p_guardian"?: boolean }; Returns: undefined },
"set_tournament_test":
{ Args: { "p_tournament": string,"p_is_test": boolean }; Returns: undefined },
"set_match_video":
{ Args: { "p_match": string,"p_video_uri": string,"p_court"?: string,"p_offset_ms"?: number,"p_point_scoring"?: boolean }; Returns: undefined },
"set_court_calibration":
{ Args: { "p_court": string,"p_calibration": Json,"p_note"?: string }; Returns: undefined },
"set_my_sports":
{ Args: { "p_sports": string[] }; Returns: string[] },
"create_badminton_tournament":
{ Args: { "p_name": string,"p_venue": string,"p_description": string,"p_starts_on": string,"p_ends_on": string,"p_registration_closes_at": string | null,"p_categories": Json }; Returns: string },
"create_pickleball_tournament":
{ Args: { "p_name": string,"p_venue": string,"p_description": string,"p_starts_on": string,"p_ends_on": string,"p_registration_closes_at": string | null,"p_system": string,"p_categories": Json }; Returns: string },
"register_single":
{ Args: { "p_category": string }; Returns: string },
"host_add_single":
{ Args: { "p_category": string,"p_player": string,"p_reason"?: string }; Returns: string },
"pb_generate_draw":
{ Args: { "p_category": string,"p_format"?: string,"p_group_size"?: number,"p_qualifiers"?: number,"p_seeding"?: string }; Returns: string },
"pb_social_next_round":
{ Args: { "p_category": string }; Returns: number },
"pb_social_undo_round":
{ Args: { "p_category": string }; Returns: number },
"pb_social_standings":
{ Args: { "p_category": string }; Returns: { "player_id": string,"full_name": string,"played": number,"won": number,"points_for": number,"points_against": number,"sat_out": number,"rank": number }[] },
"ladder_challenge":
{ Args: { "p_category": string,"p_target": string,"p_challenger"?: string | null }; Returns: string },
"ladder_respond":
{ Args: { "p_challenge": string,"p_accept": boolean }; Returns: string },
"ladder_report":
{ Args: { "p_challenge": string,"p_sets": Json }; Returns: undefined },
"ladder_set_order":
{ Args: { "p_category": string,"p_entries": string[] }; Returns: undefined },
"my_entry":
{ Args: { "p_category": string }; Returns: string },
"league_save_squad":
{ Args: { "p_category": string,"p_squad": string | null,"p_name": string,"p_players": string[] | null }; Returns: string },
"league_delete_squad":
{ Args: { "p_squad": string }; Returns: undefined },
"league_generate_fixtures":
{ Args: { "p_category": string,"p_double"?: boolean,"p_first"?: string | null,"p_days"?: number }; Returns: number },
"league_set_lineup":
{ Args: { "p_tie": string,"p_side": string,"p_lineup": Json }; Returns: undefined },
"league_concede":
{ Args: { "p_tie": string,"p_no": number,"p_side": string }; Returns: undefined },
"league_add_decider":
{ Args: { "p_tie": string,"p_home": string[],"p_away": string[] }; Returns: string },
"league_tie_summary":
{ Args: { "p_tie": string }; Returns: Json },
"league_tie_access":
{ Args: { "p_tie": string }; Returns: boolean },
"league_rubber_name":
{ Args: { "p_tie": string,"p_no": number }; Returns: string },
"league_add_tie":
{ Args: { "p_category": string,"p_round": number,"p_home": string,"p_away": string,"p_starts_at"?: string | null,"p_court"?: string }; Returns: string },
"league_update_tie":
{ Args: { "p_tie": string,"p_starts_at": string | null,"p_court": string }; Returns: undefined },
"league_set_decider":
{ Args: { "p_category": string,"p_points": number,"p_win_by": number,"p_system": string | null,"p_team": boolean }; Returns: undefined },
"league_set_captain":
{ Args: { "p_squad": string,"p_player": string | null }; Returns: undefined },
"league_start_rubber":
{ Args: { "p_tie": string,"p_no": number,"p_home": string[],"p_away": string[] }; Returns: string },
"league_table":
{ Args: { "p_category": string }; Returns: { "squad_id": string,"name": string,"played": number,"won": number,"drawn": number,"lost": number,"points": number,"rubbers_for": number,"rubbers_against": number,"games_for": number,"games_against": number,"points_for": number,"points_against": number,"rank": number }[] },
"kitchen_set_accepting":
{ Args: { "p_accepting": boolean,"p_pin": string,"p_token": string }; Returns: undefined
                           },
"kitchen_set_available":
{ Args: { "p_available": boolean,"p_item": string,"p_pin": string,"p_token": string }; Returns: undefined
                           },
"kitchen_set_paid":
{ Args: { "p_order": string,"p_paid": boolean,"p_pin": string,"p_token": string }; Returns: undefined
                           },
"kitchen_set_status":
{ Args: { "p_order": string,"p_pin": string,"p_reason"?: string,"p_status": Database["public"]['Enums']["food_order_status"],"p_token": string }; Returns: undefined
                           },
"place_food_order":
{ Args: { "p_court"?: string,"p_fulfilment": string,"p_items": Json,"p_name": string,"p_note"?: string,"p_pay"?: string,"p_phone": string,"p_stall": string }; Returns: Json
                           },
"admin_publish_rating_run":
{ Args: { "p_run": number,"p_reason": string }; Returns: undefined },
"admin_discard_rating_run":
{ Args: { "p_run": number,"p_reason": string }; Returns: undefined },
"admin_rating_review":
{ Args: { "p_run": number }; Returns: { "player_id": string,"full_name": string,"gender": string,"level": string,"rating": number,"sd": number,"n_matches": number,"current_rating": number | null,"change": number | null }[] },
"admin_set_rating_review":
{ Args: { "p_on": boolean,"p_reason": string }; Returns: undefined },
"admin_set_levels_source":
{ Args: { "p_source": string,"p_reason": string }; Returns: undefined },
"admin_set_promotion_rule":
{ Args: { "p_min_matches": number,"p_percentile": number,"p_min_group": number,"p_reason": string }; Returns: undefined },
"player_results":
{ Args: { "p_sport"?: string }; Returns: { "player_id": string,"full_name": string,"gender": string | null,"played": number,"won": number,"lost": number,"games_for": number,"games_against": number }[] },
"mark_notifications_read":
{ Args: { "p_upto"?: number }; Returns: undefined },
"mark_notifications_read_ids":
{ Args: { "p_ids": number[] }; Returns: undefined },
"clear_notifications":
{ Args: { "p_ids"?: number[] }; Returns: number },
"post_announcement":
{ Args: { "p_tournament": string,"p_title": string,"p_body": string,"p_include_new"?: boolean }; Returns: number },
"is_entrant_of":
{ Args: { "p_tournament": string }; Returns: boolean },
"player_results_by_level":
{ Args: { "p_level": "beginner" | "medium" | "pro" }; Returns: { "player_id": string,"full_name": string,"gender": string | null,"played": number,"won": number,"lost": number,"games_for": number,"games_against": number }[] },
"dismiss_claim_candidates":
{ Args: { "p_players": string[] }; Returns: undefined },
"admin_claims":
{ Args: { "p_status"?: string }; Returns: {
              "id": string,"status": string,"created_at": string,"note": string | null,"user_email": string | null,"user_phone": string | null,"own_player": string,"own_name": string,"target_player": string,"target_name": string,"target_matches": number,"target_events": string | null,"similarity": number,"phone_match": boolean
            }[]
                           },
"admin_decide_claim":
{ Args: { "p_approve": boolean,"p_claim": string,"p_reason": string }; Returns: undefined
                           },
"admin_set_player_contact":
{ Args: { "p_email"?: string | null,"p_phone"?: string | null,"p_player": string,"p_reason": string }; Returns: undefined
                           },
"cancel_claim":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"claim_candidates":
{ Args: Record<PropertyKey, never>; Returns: {
              "player_id": string,"full_name": string,"similarity": number,"n_matches": number,"events": string | null
            }[]
                           },
"my_claim":
{ Args: Record<PropertyKey, never>; Returns: {
              "id": string,"status": string,"target_player": string,"target_name": string,"decision_reason": string | null,"created_at": string
            }[]
                           },
"request_claim":
{ Args: { "p_note"?: string,"p_player": string }; Returns: string
                           },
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
"my_host_plan":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"start_host_application":
{ Args: { "p_plan": string,"p_full_name": string,"p_phone": string,"p_club": string,"p_city": string,"p_usual_venue"?: string,"p_gstin"?: string,"p_billing_name"?: string }; Returns: string
                           },
"attach_payment_link":
{ Args: { "p_application": string,"p_link_id": string,"p_url": string }; Returns: undefined
                           },
"activate_host_subscription":
{ Args: { "p_application": string,"p_payment_id": string,"p_amount_paise": number,"p_paid_at"?: string | null }; Returns: Json
                           },
"admin_mark_host_paid":
{ Args: { "p_application": string,"p_reason": string }; Returns: Json
                           },
"revoke_host_subscription":
{ Args: { "p_subscription": string,"p_reason": string }; Returns: undefined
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
"host_set_match_format":
{ Args: { "p_category": string,"p_final"?: string,"p_group": string,"p_knockout"?: string,"p_semi"?: string }; Returns: Json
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
            "division": "MD"|"WD"|"XD"|"OD"|"MS"|"WS","food_order_status": "placed"|"accepted"|"preparing"|"ready"|"done"|"cancelled","food_invite_status": "pending"|"accepted"|"declined"|"cancelled"|"expired","entry_status": "pending_partner"|"confirmed"|"solo_pool"|"withdrawn"|"cancelled"|"waitlisted","gender": "M"|"F","level": "beginner"|"medium"|"pro","match_stage": "group"|"knockout"|"plate"|"league"|"americano"|"supertiebreak"|"ladder","match_status": "scheduled"|"live"|"final"|"voided","request_status": "pending"|"accepted"|"declined"|"expired"|"cancelled","run_status": "queued"|"running"|"done"|"failed","tournament_status": "draft"|"open"|"closed"|"live"|"completed"|"submitted"|"cancelled"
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
