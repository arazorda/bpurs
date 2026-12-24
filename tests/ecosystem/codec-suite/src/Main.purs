module Main where

import Prelude

import Data.Argonaut.Core as J
import Data.Bifunctor (bimap)
import Data.Codec as Codec
import Data.Codec.Argonaut as CA
import Data.Codec.Argonaut.Common as CAC
import Data.Codec.Argonaut.Record as CAR
import Data.Codec.Argonaut.Sum as CAS
import Data.Either (Either(..))
import Data.Foldable (foldl)
import Data.List as List
import Data.Maybe (Maybe(..))
import Data.Newtype (class Newtype, unwrap, wrap)
import Data.Profunctor (dimap)
import Data.String as String
import Data.Tuple (Tuple(..))
import Effect (Effect)
import Effect.Console (log)
import Foreign.Object as FO
import Test.QuickCheck (Result(..), mkSeed, quickCheckPure')
import Test.QuickCheck.Arbitrary (class Arbitrary, arbitrary)
import Test.QuickCheck.Gen as Gen

newtype UserId = UserId Int

derive instance newtypeUserId :: Newtype UserId _
derive instance eqUserId :: Eq UserId
derive instance ordUserId :: Ord UserId

instance showUserId :: Show UserId where
  show (UserId n) = "UserId(" <> show n <> ")"

instance arbUserId :: Arbitrary UserId where
  arbitrary = UserId <$> Gen.chooseInt 1 10000

data Role
  = Admin
  | Editor
  | Viewer

derive instance eqRole :: Eq Role

instance showRole :: Show Role where
  show = case _ of
    Admin -> "Admin"
    Editor -> "Editor"
    Viewer -> "Viewer"

data Event
  = Created { id :: UserId, name :: String }
  | Renamed { id :: UserId, oldName :: String, newName :: String }
  | Deleted UserId

derive instance eqEvent :: Eq Event

instance showEvent :: Show Event where
  show = case _ of
    Created r -> "Created(" <> show r.id <> "," <> r.name <> ")"
    Renamed r -> "Renamed(" <> show r.id <> "," <> r.oldName <> "->" <> r.newName <> ")"
    Deleted u -> "Deleted(" <> show u <> ")"

type Profile =
  { id :: UserId
  , username :: String
  , active :: Boolean
  , score :: Int
  , role :: Role
  , bio :: Maybe String
  , tags :: Array String
  , extra :: Tuple Int (Either String Boolean)
  , meta :: FO.Object Int
  }

userIdCodec :: CA.JsonCodec UserId
userIdCodec = dimap unwrap wrap CA.int

roleCodec :: CA.JsonCodec Role
roleCodec = CAS.enumSum printRole parseRole
  where
  printRole = case _ of
    Admin -> "admin"
    Editor -> "editor"
    Viewer -> "viewer"
  parseRole = case _ of
    "admin" -> Just Admin
    "editor" -> Just Editor
    "viewer" -> Just Viewer
    _ -> Nothing

data EventTag = TagCreated | TagRenamed | TagDeleted

eventCodec :: CA.JsonCodec Event
eventCodec = CAS.taggedSum "Event" printTag parseTag dec enc
  where
  printTag = case _ of
    TagCreated -> "created"
    TagRenamed -> "renamed"
    TagDeleted -> "deleted"
  parseTag = case _ of
    "created" -> Just TagCreated
    "renamed" -> Just TagRenamed
    "deleted" -> Just TagDeleted
    _ -> Nothing
  dec = case _ of
    TagCreated -> Right (\j -> Created <$> CA.decode createdPayload j)
    TagRenamed -> Right (\j -> Renamed <$> CA.decode renamedPayload j)
    TagDeleted -> Right (\j -> Deleted <$> CA.decode userIdCodec j)
  enc = case _ of
    Created r -> Tuple TagCreated (Just (CA.encode createdPayload r))
    Renamed r -> Tuple TagRenamed (Just (CA.encode renamedPayload r))
    Deleted u -> Tuple TagDeleted (Just (CA.encode userIdCodec u))
  createdPayload = CAR.object "CreatedPayload" { id: userIdCodec, name: CA.string }
  renamedPayload = CAR.object "RenamedPayload" { id: userIdCodec, oldName: CA.string, newName: CA.string }

profileCodec :: CA.JsonCodec Profile
profileCodec = CAR.object "Profile"
  { id: userIdCodec
  , username: CA.string
  , active: CA.boolean
  , score: CA.int
  , role: roleCodec
  , bio: CAC.maybe CA.string
  , tags: CA.array CA.string
  , extra: CAC.tuple CA.int (CAC.either CA.string CA.boolean)
  , meta: CAC.foreignObject CA.int
  }

roundTrip :: forall a. Eq a => CA.JsonCodec a -> a -> Either String Boolean
roundTrip codec val =
  let
    encoded = CA.encode codec val
    decoded = CA.decode codec encoded
  in
    bimap CA.printJsonDecodeError (_ == val) decoded

genRole :: Gen.Gen Role
genRole = do
  n <- Gen.chooseInt 0 2
  pure case n of
    0 -> Admin
    1 -> Editor
    _ -> Viewer

genSmallString :: Gen.Gen String
genSmallString = do
  n <- Gen.chooseInt 0 5
  case n of
    0 -> pure "alpha"
    1 -> pure "beta-42"
    2 -> pure "gamma_ok"
    3 -> pure ""
    4 -> pure "hello world"
    _ -> pure "purescript"

genEvent :: Gen.Gen Event
genEvent = do
  tag <- Gen.chooseInt 0 2
  uid <- arbitrary
  s1 <- genSmallString
  s2 <- genSmallString
  pure case tag of
    0 -> Created { id: uid, name: s1 }
    1 -> Renamed { id: uid, oldName: s1, newName: s2 }
    _ -> Deleted uid

genProfile :: Gen.Gen Profile
genProfile = do
  id <- arbitrary
  username <- genSmallString
  active <- arbitrary
  score <- Gen.chooseInt (-500) 500
  role <- genRole
  hasBio <- arbitrary
  bioStr <- genSmallString
  tagCount <- Gen.chooseInt 0 3
  tags <- Gen.vectorOf tagCount genSmallString
  extraN <- Gen.chooseInt 0 100
  isLeft <- arbitrary
  extraStr <- genSmallString
  extraBool <- arbitrary
  m1 <- Gen.chooseInt 0 10
  m2 <- Gen.chooseInt 0 10
  pure
    { id
    , username
    , active
    , score
    , role
    , bio: if hasBio then Just bioStr else Nothing
    , tags
    , extra: Tuple extraN (if isLeft then Left extraStr else Right extraBool)
    , meta: FO.fromFoldable [ Tuple "a" m1, Tuple "b" m2 ]
    }

countPasses :: forall s. List.List (Tuple s Result) -> Tuple Int Int
countPasses = foldl step (Tuple 0 0)
  where
  step (Tuple pass fail) (Tuple _ res) = case res of
    Success -> Tuple (pass + 1) fail
    Failed _ -> Tuple pass (fail + 1)

main :: Effect Unit
main = do
  let
    sampleProfile :: Profile
    sampleProfile =
      { id: UserId 42
      , username: "alice"
      , active: true
      , score: 9001
      , role: Admin
      , bio: Just "compiler hacker"
      , tags: [ "purs", "codec", "bpurs" ]
      , extra: Tuple 7 (Right true)
      , meta: FO.fromFoldable [ Tuple "x" 1, Tuple "y" 2 ]
      }

    encodedProfile = CA.encode profileCodec sampleProfile
    profileRt = roundTrip profileCodec sampleProfile
    events =
      [ Created { id: UserId 1, name: "init" }
      , Renamed { id: UserId 1, oldName: "init", newName: "v2" }
      , Deleted (UserId 1)
      ]
    eventsCodec = CA.array eventCodec
    eventsRt = roundTrip eventsCodec events

    listCodec = CAC.list CA.int
    listVal = List.fromFoldable [ 10, 20, 30, 40 ]
    listRt = roundTrip listCodec listVal

    -- Negative test: decoding invalid JSON produces expected error
    badRole = CA.decode roleCodec (J.fromString "superuser")
    badProfile = CA.decode profileCodec J.jsonEmptyObject

    -- Deterministic QuickCheck round-trips (seed 12345, 50 cases each)
    qcProfile = countPasses $ quickCheckPure' (mkSeed 12345) 50 do
      p <- genProfile
      pure case roundTrip profileCodec p of
        Right true -> Success
        Right false -> Failed "profile mismatch"
        Left err -> Failed err

    qcEvent = countPasses $ quickCheckPure' (mkSeed 67890) 50 do
      e <- genEvent
      pure case roundTrip eventCodec e of
        Right true -> Success
        Right false -> Failed "event mismatch"
        Left err -> Failed err

    composedCodec :: Codec.Codec' (Either CA.JsonDecodeError) J.Json String
    composedCodec = CA.string

    composedRt = Codec.decode composedCodec (Codec.encode composedCodec "codec-ok")

  log $ "profile.json=" <> J.stringify encodedProfile
  log $ "profile.rt=" <> show profileRt
  log $ "events.rt=" <> show eventsRt
  log $ "list.rt=" <> show listRt
  log $ "composed.rt=" <> show (bimap CA.printJsonDecodeError identity composedRt)
  log $ "badRole.isLeft=" <> show
    ( case badRole of
        Left _ -> true
        Right _ -> false
    )
  log $ "badProfile.errContains=" <> show (case badProfile of
    Left e -> String.contains (String.Pattern "Profile") (CA.printJsonDecodeError e)
    Right _ -> false)
  log $ "qc.profile=" <> show qcProfile
  log $ "qc.event=" <> show qcEvent
  log "CODEC_SUITE_OK"
