module Main where

data Maybe a = Nothing | Just a

-- Complex offside layout exercising LytLet, LytLetStmt, LytWhere, LytOf,
-- LytCaseGuard, LytIf/LytThen, LytDo, LytAdo, and `in` unwinding.
layoutTorture :: Maybe Int -> Boolean -> Int
layoutTorture m flag =
  let
    a =
      if flag then
        let
          b = 10
          c = b
        in
          case m of
            Just n
              | flag ->
                  let d = n in d
              | true -> c
            Nothing -> b
      else
        helper 5
  in
    a
  where
  helper :: Int -> Int
  helper x =
    let
      y = case Just x of
        Just z
          | true ->
              if false then 0
              else let w = z in w
        _ -> 0
    in
      y

bind :: forall a b. Maybe a -> (a -> Maybe b) -> Maybe b
bind Nothing _ = Nothing
bind (Just x) f = f x

discard :: forall a b. Maybe a -> (a -> Maybe b) -> Maybe b
discard = bind

map :: forall a b. (a -> b) -> Maybe a -> Maybe b
map _ Nothing = Nothing
map f (Just x) = Just (f x)

apply :: forall a b. Maybe (a -> b) -> Maybe a -> Maybe b
apply (Just f) (Just x) = Just (f x)
apply _ _ = Nothing

doWhereInUnwind :: Maybe Int -> Maybe Int
doWhereInUnwind m = do
  x <- m
  let
    y =
      if true then let z = x in z
      else x
  Just y
  where
  _unusedHelper :: Int
  _unusedHelper = 1

adoInUnwind :: Maybe Int -> Maybe Int -> Maybe Int
adoInUnwind a b = ado
  x <- a
  y <- b
  in let r = if true then x else y in r
