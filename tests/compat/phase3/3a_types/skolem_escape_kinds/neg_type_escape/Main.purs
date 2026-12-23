module Main where

foreign import run :: forall r. (forall a. a -> r) -> r

constInt :: forall a. a -> Int
constInt _ = 0

escapeType :: Int
escapeType = constInt (run (\x -> x))
