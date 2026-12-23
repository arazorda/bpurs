module Main where

type ClosedRec =
  { x :: Int
  , y :: String
  , nested :: { z :: Int, keep :: Boolean }
  }

updateClosed :: ClosedRec -> ClosedRec
updateClosed r = r { x = 100, nested { z = 200 } }

updateOpen :: forall r. { x :: Int | r } -> { x :: Int | r }
updateOpen r = r { x = 99 }

updateOpenComputed
  :: forall r
   . { "a-b" :: Int, "123" :: String, "😀" :: Boolean | r }
  -> { "a-b" :: Int, "123" :: String, "😀" :: Boolean | r }
updateOpenComputed r = r { "a-b" = 7, "123" = "updated", "😀" = true }

updateOpenNested
  :: forall r1 r2
   . { inner :: { k :: Int | r2 } | r1 }
  -> { inner :: { k :: Int | r2 } | r1 }
updateOpenNested r = r { inner { k = 42 } }
