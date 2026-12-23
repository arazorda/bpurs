module Main
  ( module Lib
  , addInt
  , compute
  , computeNothing
  , computeJust
  , described
  , recUpdate
  ) where

import Lib (Maybe(..), Score(..), describe, mapMaybe, unwrapScore)

foreign import addInt :: Int -> Int -> Int

compute :: Maybe Int -> Int
compute m = case mapMaybe (addInt 10) m of
  Nothing -> 0
  Just n -> addInt n (unwrapScore (Score 5))

computeNothing :: Int
computeNothing = compute Nothing

computeJust :: Int
computeJust = compute (Just 27)

described :: String
described = describe (Just 1)

recUpdate :: { x :: Int, y :: String } -> { x :: Int, y :: String }
recUpdate r = r { x = addInt r.x 1 }
